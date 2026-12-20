from datetime import datetime, timezone
import unittest
from tau_jobs import ROOT, LISTING, discover

NOW=datetime(2026,12,20,10,tzinfo=timezone.utc)
ROLE="מתאם/ת מערכות מחשוב ומידע (JB-1430)"
DETAIL=ROOT+"/position/jb-1430/2026"


class TestTauJobs(unittest.TestCase):
    def run_scan(self, *, visibility="חיצוני", deadline="27/12/2026", wrong=False, upload=True):
        calls=[]
        def fetch(url):
            calls.append(url)
            if url==LISTING:
                return f'<table><tr><th>התפקיד</th><th>היחידה</th><th>פרסום פנימי/חיצוני</th><th>מועד אחרון</th></tr><tr><td><a href="/position/jb-1430/2026">{ROLE}</a></td><td>הנדסה</td><td>{visibility}</td><td>{deadline}</td></tr></table>'
            if url==DETAIL:
                return (f'<h1>{ROLE}</h1><p>תיאור התפקיד: טיפול בתקלות ותפעול. מועד אחרון להגשת מועמדות</p>'
                        f'<a href="/candidate_for_position?title={ROLE}&amp;mail=&amp;id=2026/פרסום/{"JB-9999" if wrong else "JB-1430"}">הגשה</a>')
            self.assertTrue(url.startswith(ROOT+"/candidate_for_position?"))
            self.assertIn("id=2026%2F",url)
            return f'<h1>הגשת מועמדות למשרה</h1><h2>{ROLE}</h2><form>{"<input type=file>" if upload else ""}</form>'
        return discover(NOW, fetch),calls

    def test_verified_direct_scoped_form(self):
        found,calls=self.run_scan()
        self.assertEqual(len(calls),3)
        self.assertTrue(found["complete"])
        self.assertEqual(found["leads"][0]["requisitionId"],"JB-1430")

    def test_unknown_or_internal_is_not_published(self):
        for kwargs in ({"visibility":"פנימי"},{"deadline":"19/12/2026"},{"deadline":"לא ידוע"}):
            found,calls=self.run_scan(**kwargs)
            self.assertEqual(len(calls),1)
            self.assertEqual(found["leads"],[])

    def test_wrong_requisition_or_generic_form_is_held(self):
        for kwargs in ({"wrong":True},{"upload":False}):
            found,_=self.run_scan(**kwargs)
            self.assertFalse(found["complete"])
            self.assertEqual(found["stats"]["holds"],1)
            self.assertEqual(found["leads"],[])

if __name__=="__main__":
    unittest.main()
