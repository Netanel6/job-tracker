"""Independent create-only feed writer. No Gmail or status writes."""
import json
import sys
from uuid import uuid4
from datetime import datetime, timezone
from urllib.error import HTTPError

from firestore_io import Board, Refused, identity_token, stamp, validate
from jobs_scan import collect

JOB_IDENTITY = "tracker-cutover-jobs@netanel-job-tracker.iam.gserviceaccount.com"


def save(service, now, collect_jobs=collect, *, emit=None):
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
    result = {}
    saved_ids, conflict_ids, unconfirmed_ids = set(), set(), set()
    run_id = uuid4().hex
    phase = "snapshot"
    emit = emit or (lambda event: print(json.dumps(event, ensure_ascii=False)))

    def commit_openings(chunk):
        nonlocal verified, conflicts
        try:
            confirmed = service.commit("jobs", chunk)
            if confirmed != len(chunk):
                unconfirmed_ids.update(item["id"] for item in chunk)
                raise Refused("Opening writes not fully verified")
            verified += confirmed
            saved_ids.update(item["id"] for item in chunk)
        except HTTPError as error:
            if error.code not in (409, 412):
                unconfirmed_ids.update(item["id"] for item in chunk)
                raise
            if len(chunk) == 1:
                conflicts += 1
                conflict_ids.add(chunk[0]["id"])
                return
            mid = len(chunk) // 2
            commit_openings(chunk[:mid])
            commit_openings(chunk[mid:])
        except Exception:
            unconfirmed_ids.update(item["id"] for item in chunk)
            raise

    try:
        snapshot = service.snapshot(("openings", "applications"))
        phase = "collect"
        result = collect_jobs(snapshot, now, rotation)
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
        phase = "write"
        for offset in range(0, len(items), 30):
            commit_openings(items[offset:offset + 30])
    except Exception as error:
        failed = error
    report = {"jobsScanAt": stamp(now), "jobsAdded": verified,
              "feedsChecked": stats.get("feeds_verified", 0),
              "feedsTotal": stats.get("feeds_configured", 0),
              "errors": stats.get("feed_errors", 0) + stats.get("application_checks_failed", 0) + stats.get("public_errors", 0) + conflicts + int(failed is not None),
              "uncovered": stats.get("manual_sources_uncovered", 0)}
    report_verified = False
    try:
        if service.commit("jobs", [{"collection": "jobScanReports", "id": run_id,
                                    "create": True, "data": report}]) != 1:
            raise Refused("Scan report not verified")
        report_verified = True
    finally:
        sources = result.get("sources", [])
        origins = result.get("mutationSources", {})
        for source in sources:
            source_id = source["sourceId"]
            source["savedVerified"] = sum(origins.get(i) == source_id for i in saved_ids)
            source["writeConflicts"] = sum(origins.get(i) == source_id for i in conflict_ids)
            source["writeUnconfirmed"] = sum(origins.get(i) == source_id for i in unconfirmed_ids)
        emit({"event": "job_scan_diagnostics", "version": 1, "runId": run_id,
              "scanAt": stamp(now), "group": rotation,
              "outcome": "failed" if failed or not report_verified else
                         "partial" if report["errors"] or result.get("holds") or
                         any(s["status"] in {"failed", "partial"} for s in sources) else "completed",
              "failedPhase": phase if failed else "report" if not report_verified else None,
              "reportVerified": report_verified, "savedVerified": verified,
              "stats": stats, "sources": sources})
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
