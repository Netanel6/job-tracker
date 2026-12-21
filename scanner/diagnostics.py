"""Per-run, per-source diagnostics. No posting content, credentials or persistence."""
from collections import Counter
from threading import Lock
from time import monotonic
from urllib.error import HTTPError


class SourceDiagnostics:
    def __init__(self, source_id, kind, selected, supported=True):
        self.lock = Lock()
        self.value = {
            "sourceId": source_id, "kind": kind,
            "status": "not_scanned" if supported else "unsupported",
            "reason": ("pending" if selected else "rotation") if supported else "no_adapter",
            "coverage": "bounded" if kind == "referral" else "listing",
            "requests": 0, "requestErrors": 0, "requestMs": 0,
            "postings": 0, "matched": 0, "duplicates": 0, "deferred": 0,
            "applicationFailures": 0, "planned": 0, "savedVerified": 0,
            "writeConflicts": 0, "writeUnconfirmed": 0,
            "rejections": Counter(), "errorTypes": Counter(),
        }

    def read(self, reader):
        def request(url):
            start = monotonic()
            with self.lock:
                self.value["requests"] += 1
            try:
                return reader(url)
            except Exception as error:
                # Never log exception messages, response bodies or request URLs.
                code = ("http_" + str(error.code) if isinstance(error, HTTPError)
                        else "timeout" if isinstance(error, TimeoutError)
                        else type(error).__name__)
                with self.lock:
                    self.value["requestErrors"] += 1
                    self.value["errorTypes"][code] += 1
                raise
            finally:
                with self.lock:
                    self.value["requestMs"] += max(0, round((monotonic() - start) * 1000))
        return request

    def finish(self, valid):
        self.value["status"] = "success" if valid else "failed"
        self.value["reason"] = "completed" if valid else "fetch_or_parse_failed"

    def export(self):
        result = dict(self.value)
        result["rejections"] = dict(result["rejections"])
        result["errorTypes"] = dict(result["errorTypes"])
        if result["status"] == "success" and (
                result["requestErrors"] or result["applicationFailures"] or result["deferred"]
                or result["rejections"].get("unverified", 0)
                or result["rejections"].get("unsupported_provider", 0)):
            result["status"] = "partial"
            result["reason"] = "incomplete_validation"
        return result
