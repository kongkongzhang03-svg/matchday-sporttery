"""Historical opening quotes must never mix legs, providers, or closing fields."""
import sys
from pathlib import Path
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from collect_score_research import opening, core_opening

class OpeningOddsTests(unittest.TestCase):
    def offer(self):
        return {'provider':{'name':'Example'},'moneyline':{k:{'open':{'odds':v},'close':{'odds':'+900'}} for k,v in zip(('home','draw','away'),('+120','+240','-150'))}}

    def test_complete_opening_same_provider(self):
        q=opening({'pickcenter':[self.offer()]})
        self.assertEqual(q['odds'],[2.2,3.4,1.666667])
        self.assertIsNone(q['quoteAt'])
        self.assertEqual(q['quoteType'],'source-labelled-opening')

    def test_missing_leg_never_uses_close(self):
        offer=self.offer(); del offer['moneyline']['draw']['open']
        self.assertIsNone(opening({'pickcenter':[offer]}))

    def test_different_providers_never_combined(self):
        first=self.offer(); second=self.offer()
        del first['moneyline']['draw']['open']; del second['moneyline']['home']['open']
        self.assertIsNone(opening({'pickcenter':[first,second]}))

    def test_missing_market(self):
        self.assertIsNone(opening({}))

    def test_core_opening_and_live_provider_rejection(self):
        offer={'provider':{'name':'ESPN BET'},'homeTeamOdds':{'open':{'moneyLine':{'american':'+525'}}},'awayTeamOdds':{'open':{'moneyLine':{'american':'-200'}}},'open':{'draw':{'american':'+340'}}}
        self.assertEqual(core_opening({'items':[offer]})['odds'],[6.25,4.4,1.5])
        offer['provider']['name']='ESPN BET - Live Odds'
        self.assertIsNone(core_opening({'items':[offer]}))

    def test_core_incomplete_opening_never_uses_current(self):
        offer={'provider':{'name':'Example'},'homeTeamOdds':{'open':{'moneyLine':{'american':'+525'}}},'awayTeamOdds':{'open':{'moneyLine':{'american':'-200'}}},'current':{'draw':{'american':'+340'}}}
        self.assertIsNone(core_opening({'items':[offer]}))
