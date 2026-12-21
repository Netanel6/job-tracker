"""Offline acceptance tests for attribution, partial coverage and write uncertainty."""
import copy
import json
from datetime import datetime, timezone
from unittest import TestCase
from unittest.mock import Mock, patch
from urllib.error import HTTPError

from firestore_io import Refused
from jobs_only import save
from jobs_scan import collect
from test_jobs_dedup import listing

NOW = datetime(2026, 12, 21, 10, 45, tzinfo=timezone.utc)
REGISTRY = {"B": {"feeds": [["greenhouse", "fixture", "Example"]], "careerPages": []}}


def official(rows):
    def request(url):
        if "questions=true" in url:
            job_id = int(url.split("/jobs/")[1].split("?")[0])
            return {**listing(job_id), "questions": [{}]}
        return {"jobs": rows}
    return request


class DiagnosticsTests(TestCase):
    def setUp(self):
        # An accidentally un-injected request must fail rather than access the network.
        self.network = patch("jobs_scan._open", side_effect=AssertionError("No live I/O"))
        self.network.start()
        self.addCleanup(self.network.stop)

    def test_rejection_funnel_and_existing_manual_record_are_preserved(self):
        rows = [listing(10001), listing(10002),
                {**listing(10003), "title": "QA Android Engineer"},
                {**listing(10004), "location": {"name": "London"}},
                {**listing(10005), "title": "Backend Developer", "content": "Python"},
                {**listing(10006), "application_deadline": "2020-01-01T00:00:00Z"},
                {**listing(10007), "title": "Product Manager"},
                {**listing(10008), "content": "this job is closed"},
                {**listing(10009), "absolute_url": "https://example.test/unverified"}, None]
        board = {"openings": [{"id": "manually-closed", "value": {
            "url": listing(10002)["absolute_url"], "status": "closed"}}]}
        original = copy.deepcopy(board)
        result = collect(board, NOW, "B", registry=REGISTRY, get_json=official(rows))
        source, = result["sources"]
        self.assertEqual(source["postings"], 10)
        self.assertEqual(source["rejections"], dict.fromkeys(
            ["qa", "location", "match", "deadline", "role", "closed", "unverified", "unsupported"], 1))
        self.assertEqual(source["duplicates"], 1)
        self.assertEqual(source["planned"], 1)
        self.assertEqual(source["requests"], 2)
        self.assertEqual(source["savedVerified"], 0)
        self.assertEqual(result["mutationSources"], {"greenhouse-fixture-10001": "greenhouse:fixture"})
        self.assertEqual(board, original)

    def test_failed_source_does_not_discard_success_or_leak_error_message(self):
        registry = copy.deepcopy(REGISTRY)
        registry["B"]["feeds"].append(["greenhouse", "broken", "Broken"])
        registry["A"] = {"feeds": [["ashby", "idle", "Idle"]],
                         "careerPages": ["https://unsupported.test/"]}
        for failure in [HTTPError("https://secret.test", 403, "secret", {}, None),
                        HTTPError("https://secret.test", 429, "secret", {}, None), TimeoutError("secret")]:
            def request(url):
                if "/broken/" in url:
                    raise failure
                return official([listing(10001)])(url)
            result = collect({}, NOW, "B", registry=registry, get_json=request)
            sources = {s["sourceId"]: s for s in result["sources"]}
            self.assertEqual(len(result["mutations"]), 1)
            self.assertEqual(sources["greenhouse:broken"]["status"], "failed")
            self.assertEqual(sources["greenhouse:broken"]["requests"], 1)
            self.assertEqual(sources["ashby:idle"]["status"], "not_scanned")
            self.assertEqual(sources["https://unsupported.test/"]["status"], "unsupported")
            self.assertNotIn("secret", json.dumps(result["sources"]))

    def test_empty_feed_is_distinct_from_malformed_feed(self):
        for payload, expected in [({"jobs": []}, "success"), ({"jobs": "bad"}, "failed"),
                                  ({"jobs": [], "meta": {"total": 1}}, "failed")]:
            result = collect({}, NOW, "B", registry=REGISTRY, get_json=lambda _: payload)
            self.assertEqual(result["sources"][0]["status"], expected)

    def test_referral_depth_and_unsupported_provider_are_visible(self):
        seed = "https://workfinder.co.il/jobs"
        registry = {"C": {"feeds": [], "careerPages": [seed]}}
        calls = []
        def html(url):
            calls.append(url)
            if url == seed:
                return ''.join(f'<a href="/job/{i}/role">job</a>' for i in range(3))
            return '<a href="https://www.comeet.com/jobs/company/12.34/title/56.78">job</a>'
        result = collect({}, NOW, "C", registry=registry, get_html=html)
        source, = result["sources"]
        self.assertEqual(len(calls), 3)
        self.assertEqual(source["detailsFound"], 3)
        self.assertEqual(source["detailsChecked"], 2)
        self.assertEqual(source["deferred"], 1)
        self.assertEqual(source["rejections"]["unsupported_provider"], 1)
        self.assertEqual(source["coverage"], "bounded")
        self.assertEqual(source["status"], "partial")

    def test_application_failure_and_mutation_cap_are_visible(self):
        def request(url):
            if "questions=true" in url:
                raise TimeoutError()
            return {"jobs": [listing(10000 + i) for i in range(27)]}
        result = collect({}, NOW, "B", registry=REGISTRY, get_json=request)
        source, = result["sources"]
        self.assertEqual(source["deferred"], 2)
        self.assertEqual(source["applicationFailures"], 25)
        self.assertEqual(source["errorTypes"], {"timeout": 25})
        self.assertEqual(result["mutations"], [])

    def test_official_source_failure_is_not_empty_success(self):
        result = collect({}, NOW, "D", registry={"D": {"feeds": [], "careerPages": [
            "https://physics-h.tau.ac.il/positions"]}}, get_html=Mock(side_effect=TimeoutError()))
        source, = result["sources"]
        self.assertEqual(source["status"], "failed")
        self.assertEqual(source["errorTypes"], {"timeout": 1})

    def test_duplicate_from_direct_and_referral_is_attributed_once(self):
        seed = "https://workfinder.co.il/jobs"
        registry = copy.deepcopy(REGISTRY)
        registry["B"]["careerPages"] = [seed]
        result = collect({}, NOW, "B", registry=registry, get_json=official([listing(10001)]),
                         get_html=lambda _: '<a href="https://job-boards.greenhouse.io/fixture/jobs/10001">job</a>')
        direct, referral = result["sources"]
        self.assertEqual(len(result["mutations"]), 1)
        self.assertEqual(direct["planned"], 1)
        self.assertEqual(referral["duplicates"], 1)
        self.assertEqual(referral["planned"], 0)

    def test_write_success_conflict_and_uncertainty_have_separate_counts(self):
        for outcome in ["success", "conflict", "uncertain", "short_count"]:
            result = collect({}, NOW, "B", registry=REGISTRY, get_json=official([listing(10001)]))
            events = []
            svc = Mock()
            def commit(lane, batch):
                if batch[0]["collection"] == "openings":
                    if outcome == "conflict":
                        raise HTTPError("https://example.test", 409, "conflict", {}, None)
                    if outcome == "uncertain":
                        raise Refused("readback unavailable")
                    if outcome == "short_count":
                        return 0
                return len(batch)
            svc.commit.side_effect = commit
            if outcome in {"uncertain", "short_count"}:
                with self.assertRaises(Refused):
                    save(svc, NOW, lambda *_: result, emit=events.append)
            else:
                save(svc, NOW, lambda *_: result, emit=events.append)
            event, = events
            source, = event["sources"]
            self.assertEqual(source["savedVerified"], int(outcome == "success"))
            self.assertEqual(source["writeConflicts"], int(outcome == "conflict"))
            self.assertEqual(source["writeUnconfirmed"], int(outcome in {"uncertain", "short_count"}))
            self.assertEqual(event["runId"], svc.commit.call_args.args[1][0]["id"])

    def test_snapshot_and_report_failure_still_emit_diagnostics(self):
        svc = Mock()
        svc.snapshot.side_effect = Refused("snapshot failed")
        svc.commit.side_effect = Refused("report failed")
        events = []
        collector = Mock()
        with self.assertRaises(Refused):
            save(svc, NOW, collector, emit=events.append)
        collector.assert_not_called()
        event, = events
        self.assertEqual(event["outcome"], "failed")
        self.assertEqual(event["failedPhase"], "snapshot")
        self.assertFalse(event["reportVerified"])
        self.assertEqual(event["sources"], [])
