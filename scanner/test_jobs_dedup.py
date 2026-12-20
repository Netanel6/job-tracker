import unittest
from datetime import datetime, timezone

from unittest.mock import patch

from jobs_scan import collect, link_key

NOW = datetime(2026, 12, 20, 18, 45, tzinfo=timezone.utc)
REGISTRY = {"B": {"feeds": [["greenhouse", "fixture", "Example"]], "careerPages": []}}


def listing(job_id):
    return {"id": job_id, "title": "Android Developer",
            "location": {"name": "Tel Aviv"}, "content": "Kotlin Java Jetpack Compose Android SDK",
            "absolute_url": f"https://job-boards.greenhouse.io/fixture/jobs/{job_id}"}


def request(url):
    if "/12346?" in url:
        return {**listing(12346), "questions": [{"required": True}]}
    return {"jobs": [listing(12346)]}


class DedupTests(unittest.TestCase):
    def test_distinct_requisition_same_title_is_new(self):
        result = collect({"openings": [{"id": "old-12345", "value": {
            "company": "Example", "role": "Android Developer",
            "url": listing(12345)["absolute_url"]}}]}, NOW, "B", registry=REGISTRY, get_json=request)
        self.assertEqual([m["id"] for m in result["mutations"]], ["greenhouse-fixture-12346"])

    def test_exact_id_in_application_history_is_duplicate(self):
        result = collect({"applications": [{"id": "applied-12346", "value": {
            "company": "Example", "role": "Android Developer",
            "url": listing(12346)["absolute_url"] + "?utm_source=x"}}]}, NOW, "B", registry=REGISTRY, get_json=request)
        self.assertEqual(result["mutations"], [])
        self.assertEqual(result["stats"]["duplicates"], 1)

    def test_legacy_title_only_does_not_prove_duplicate(self):
        result = collect({"applications": [{"id": "legacy", "value": {
            "company": "Example", "role": "Android Developer"}}]}, NOW, "B",
            registry=REGISTRY, get_json=request)
        self.assertEqual(len(result["mutations"]), 1)

    def test_referrals_must_resolve_to_exact_official_posting(self):
        base = "https://workfinder.co.il/jobs"
        reg = {"C": {"feeds": [], "careerPages": [base]}}
        html = '<a href="https://job-boards.greenhouse.io/fixture/jobs/12346">listing</a>'
        def official(url):
            if "/12346?" in url:
                return request(url)
            return {"jobs": [{**listing(12346), "company_name": "Example"}]}
        result = collect({}, NOW, "C", registry=reg, get_html=lambda _:html, get_json=official)
        self.assertEqual(result["stats"]["referral_feeds_verified"], 1)
        self.assertEqual(result["stats"]["manual_sources_uncovered"], 1)
        self.assertEqual(len(result["mutations"]), 1)
        missing = collect({}, NOW, "C", registry=reg, get_html=lambda _:html,
                          get_json=lambda _:{"jobs": [listing(12345)]})
        self.assertFalse(missing["mutations"])


    def test_tau_application_url_matches_exact_external_posting(self):
        ref = "https://physics-h.tau.ac.il/position/jb-1430/2026"
        apply = "https://physics-h.tau.ac.il/candidate_for_position?id=2026%2F%D7%A4%D7%A8%D7%A1%D7%95%D7%9D%2FJB-1430"
        self.assertEqual(link_key(ref), link_key(apply))
        report = {"complete": True, "stats": {"listing_verified": 1, "holds": 0},
                  "leads": [{"company": "אוניברסיטת תל אביב", "role": "תמיכה טכנית", "location": "תל אביב",
                             "track": "general", "cv": "technical", "source": "official:tau", "url": apply, "detailUrl": ref}]}
        cfg = {"D": {"feeds": [], "careerPages": ["https://physics-h.tau.ac.il/positions"]}}
        with patch("tau_jobs.discover", return_value=report):
            planned = collect({}, NOW, "D", registry=cfg)
            existing = collect({"openings": [{"id":"old", "value":{"url":ref}}]}, NOW, "D", registry=cfg)
        self.assertEqual(planned["stats"]["official_sources_verified"], 1)
        self.assertEqual(planned["stats"]["manual_sources_uncovered"], 0)
        self.assertEqual(len(planned["mutations"]), 1)
        self.assertEqual(existing["mutations"], [])
