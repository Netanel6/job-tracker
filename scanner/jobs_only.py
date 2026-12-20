"""Independent create-only feed writer. No Gmail or status writes."""
import json
import sys
from uuid import uuid4
from datetime import datetime, timezone
from urllib.error import HTTPError

from firestore_io import Board, Refused, identity_token, stamp, validate
from jobs_scan import collect

JOB_IDENTITY = "tracker-cutover-jobs@netanel-job-tracker.iam.gserviceaccount.com"


def save(service, now, collect_jobs=collect):
    if now.tzinfo is None:
        raise Refused("Time zone required")
    now = now.astimezone(timezone.utc)
    if now.minute % 15 >= 12 or (now.minute // 15) % 2 != 1:
        raise Refused("Outside jobs schedule")
    rotation = "ABCD"[(now.hour % 2) * 2 + (now.minute >= 30)]
    verified = 0
    stats = {}
    failed = None
    conflicts = 0

    def commit_openings(chunk):
        nonlocal verified, conflicts
        try:
            verified += service.commit("jobs", chunk)
        except HTTPError as error:
            if error.code not in (409, 412):
                raise
            if len(chunk) == 1:
                conflicts += 1
                return
            mid = len(chunk) // 2
            commit_openings(chunk[:mid])
            commit_openings(chunk[mid:])

    try:
        result = collect_jobs(service.snapshot(("openings", "applications")), now, rotation)
        stats = result["stats"]
        items = result["mutations"]
        if items and (not (stats.get("feeds_verified") or stats.get("referral_feeds_verified") or stats.get("official_sources_verified"))
                      or stats.get("applications_verified") != len(items)):
            raise Refused("Unverified openings")
        targets = set()
        for item in items:
            if item.get("collection") != "openings" or item.get("create") is not True:
                raise Refused("Only new openings can be written")
            name, _ = validate("jobs", item)
            if name in targets:
                raise Refused("Duplicate opening target")
            targets.add(name)
        for offset in range(0, len(items), 30):
            commit_openings(items[offset:offset + 30])
    except Exception as error:
        failed = error
    report = {"jobsScanAt": stamp(now), "jobsAdded": verified,
              "feedsChecked": stats.get("feeds_verified", 0),
              "feedsTotal": stats.get("feeds_configured", 0),
              "errors": stats.get("feed_errors", 0) + stats.get("application_checks_failed", 0) + stats.get("public_errors", 0) + conflicts + int(failed is not None),
              "uncovered": stats.get("manual_sources_uncovered", 0)}
    if service.commit("jobs", [{"collection": "jobScanReports", "id": uuid4().hex,
                                "create": True, "data": report}]) != 1:
        raise Refused("Scan report not verified")
    if failed is not None:
        raise failed
    return {"group": rotation, "verified": verified, "holds": result["holds"],
            "uncovered": stats.get("manual_sources_uncovered", 0),
            "feedErrors": stats.get("feed_errors", 0)}


if __name__ == "__main__":
    try:
        board = Board(identity_token(JOB_IDENTITY))
        if sys.argv[1:] == ["--verify"]:
            snapshot = board.snapshot(("openings", "applications"))
            print(json.dumps({"jobsOnlyReadVerified": True,
                              "previousSavePresent": any(row["id"] == "greenhouse-bluevineisrael-8040420003"
                                                         for row in snapshot["openings"])}))
        elif not sys.argv[1:]:
            print(json.dumps(save(board, datetime.now(timezone.utc))))
        else:
            raise Refused("Unexpected runner options")
    except HTTPError as error:
        print(json.dumps({"jobsOnly": "failed", "http": error.code}))
        raise SystemExit(1)
    except Exception as error:
        print(json.dumps({"jobsOnly": "failed", "type": type(error).__name__}))
        raise SystemExit(1)
