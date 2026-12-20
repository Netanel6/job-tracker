from datetime import datetime, timezone
import unittest
from urllib.error import HTTPError
from unittest.mock import Mock
from firestore_io import Refused, validate
from jobs_only import save

class JobsOnlyReportTests(unittest.TestCase):
    def test_zero_results_create_an_immutable_report(self):
        svc = Mock()
        svc.commit.return_value = 1
        now = datetime(2026, 12, 20, 10, 15, tzinfo=timezone.utc)
        save(svc, now, lambda *args: {"mutations": [], "holds": 0, "stats": {
            "feeds_verified": 2, "feeds_configured": 3, "feed_errors": 1}})
        lane, (entry,) = svc.commit.call_args.args
        name, write = validate(lane, entry)
        self.assertIn("/jobScanReports/", name)
        self.assertEqual(write["currentDocument"], {"exists": False})
        self.assertEqual(entry["data"]["jobsAdded"], 0)
        self.assertEqual(entry["data"]["errors"], 1)
        with self.assertRaises(Refused):
            validate(lane, {**entry, "create": False})

    def test_collision_does_not_lose_another_valid_new_opening(self):
        svc = Mock()
        now = datetime(2026, 12, 20, 10, 15, tzinfo=timezone.utc)
        data = dict.fromkeys(("company", "role", "location", "source", "fit", "gap"), "text")
        data.update(url="https://example.test/job", addedAt="2026-12-20T10:15:00Z",
                    cv="technical", track="general")
        items = [{"collection": "openings", "id": mid, "create": True, "data": data}
                 for mid in ("fresh", "conflict")]
        def commit(lane, batch):
            if any(m["id"] == "conflict" for m in batch):
                raise HTTPError("https://example.test", 409, "collision", None, None)
            return len(batch)
        svc.commit.side_effect = commit
        save(svc, now, lambda *args: {"mutations": items, "holds": 0, "stats": {
            "referral_feeds_verified": 1, "applications_verified": 2, "public_errors": 1}})
        report = svc.commit.call_args.args[1][0]["data"]
        self.assertEqual(report["jobsAdded"], 1)
        self.assertEqual(report["errors"], 2)

    def test_scan_failure_is_reported_and_reraised(self):
        svc = Mock()
        svc.commit.return_value = 1
        svc.snapshot.side_effect = Refused("scan unavailable")
        now = datetime(2026, 12, 20, 10, 15, tzinfo=timezone.utc)
        with self.assertRaises(Refused):
            save(svc, now)
        self.assertEqual(svc.commit.call_args.args[1][0]["data"]["errors"], 1)

if __name__ == "__main__":
    unittest.main()
