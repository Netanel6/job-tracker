import unittest

from public_referrals import SOURCES, discover


class PublicReferralsTests(unittest.TestCase):
    def test_detail_routes_for_all_sources_and_no_outbound_requests(self):
        paths = {"nisha": "/job/111/", "gotfriends": "/jobslobby/software/android-developer/a/",
                 "geektime": "/job/role/", "workfinder": "/job/777/role"}
        for source, detail in paths.items():
            with self.subTest(source=source):
                seed = SOURCES[source][0]
                calls = []
                def read(url):
                    calls.append(url)
                    if url == seed:
                        return f'<a href="{detail}">role</a><a href="https://outside.test{detail}">other</a>'
                    self.assertTrue(url.endswith(detail))
                    return ('<a href="https://job-boards.greenhouse.io/official/jobs/123?utm_source=board">Apply</a>'
                            '<a href="https://job-boards.greenhouse.io.evil.test/official/jobs/999">fake</a>'
                            '<a href="https://job-boards.greenhouse.io/official">generic</a>')
                out = discover(source, read)
                self.assertEqual(len(calls), 2)
                self.assertEqual(len(out["referrals"]), 1)
                self.assertEqual(out["referrals"][0]["posting"], "123")
                self.assertFalse(out["coverage_complete"])

    def test_source_error_is_not_empty_success(self):
        def read(_):
            raise OSError("unavailable")
        out = discover("nisha", read)
        self.assertFalse(out["coverage_complete"])
        self.assertEqual(out["errors"], 1)
        self.assertEqual(out["referrals"], [])

    def test_budget_limits_reads_and_anonymous_remains_unverified(self):
        out = discover("nisha", lambda _: '<a href="/job/11/">Anonymous</a>', budget=0)
        self.assertEqual(out["checked"], 1)
        self.assertEqual(out["details_found"], 1)
        self.assertEqual(out["referrals"], [])
