import sys
from datetime import datetime, timedelta
from pathlib import Path
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from freeze_outcome_replay import eligible_quote

class ReplayInputTests(unittest.TestCase):
    def setUp(self):
        self.at=datetime.fromisoformat('2026-12-05T10:00:00+00:00')
        self.target={'id':'espn:1','kickoff':'2026-12-05T11:00:00+00:00','home':{'id':'h'},'away':{'id':'a'},'status':'finished','score':[4,0]}
        self.quote={**self.target,'status':'scheduled','score':None,'inCurrentList':True,'odds':[2,3,4],'oddsProvider':'Example','oddsObservedAt':'2026-12-05T09:59:00+00:00'}
    def test_real_pregame_record(self):
        self.assertTrue(eligible_quote(self.target,self.quote,self.at))
        self.assertTrue(eligible_quote({**self.target,'score':[0,4]},self.quote,self.at),'selection must not depend on the final outcome')
    def test_reject_postgame_stale_or_wrong_fixture(self):
        for changed in ({'status':'finished'},{'oddsObservedAt':'2026-12-05T10:01:00+00:00'},{'oddsObservedAt':'2026-12-05T09:29:00+00:00'},{'odds':[2,None,4]},{'home':{'id':'other'}},{'kickoff':'2026-12-05T12:00:00+00:00'}):
            self.assertFalse(eligible_quote(self.target,{**self.quote,**changed},self.at))
    def test_lead_time_boundary(self):
        self.assertFalse(eligible_quote(self.target,self.quote,self.at+timedelta(minutes=46)))
        self.assertFalse(eligible_quote(self.target,self.quote,self.at-timedelta(hours=25)))
