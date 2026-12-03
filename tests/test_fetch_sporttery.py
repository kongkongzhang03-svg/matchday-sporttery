"""Synthetic schema fixtures only; these values are never shipped as live data."""
import copy
import importlib.util
import json
import tempfile
import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path

spec = importlib.util.spec_from_file_location('collector', Path(__file__).resolve().parents[1] / 'scripts/fetch_sporttery.py')
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
AT = '2026-12-03T10:00:00+00:00'
NOW = datetime.fromisoformat(AT)


def row(**changes):
    value = {'matchId': 123, 'homeTeamId': 1, 'awayTeamId': 2, 'homeTeamAllName': '测试主队', 'awayTeamAllName': '测试客队', 'leagueAbbName': '测试联赛', 'matchNumStr': '周四001', 'matchDate': '2026-12-03', 'matchTime': '23:00:00', 'had': {'h': '2.10', 'd': '3.50', 'a': '3.00'}, 'hhad': {'h': '5.00', 'd': '4.00', 'a': '1.50'}}
    value.update(changes)
    return value


def fixture_response(rows):
    return {'success': True, 'value': {'matchInfoList': [{'subMatchList': rows}]}}


def result_response(rows):
    return {'success': True, 'value': {'matchResult': rows}}


class NormalizationTests(unittest.TestCase):
    def test_had_not_handicap_market(self):
        match = c.parse_list(fixture_response([row()]), AT)[0]
        self.assertEqual(match['odds'], [2.1, 3.5, 3.0])
        self.assertEqual(match['kickoff'], '2026-12-03T23:00:00+08:00')
        self.assertAlmostEqual(sum(match['probability']), 100)
        self.assertIsNone(match['score'])
        self.assertIsNone(match['statistics'])

    def test_missing_had_never_falls_back_to_hhad(self):
        self.assertIsNone(c.parse_list(fixture_response([row(had={})]), AT)[0]['odds'])

    def test_invalid_odds_rejected(self):
        for value in ('NaN', 'Infinity', '0', '-1', '1', None):
            self.assertIsNone(c.odds({'h': value, 'd': 3, 'a': 4}))

    def test_status_is_not_guessed_from_kickoff(self):
        match = c.parse_list(fixture_response([row(matchDate='2020-01-01', matchStatus='unexpected')]), AT)[0]
        self.assertEqual(match['status'], 'scheduled')
        self.assertIsNone(match['score'])

    def test_confirmed_result_required(self):
        pending=c.parse_results(result_response([row(sectionsNo999='2:1',matchResultStatus='1')]), AT)[0]
        final=c.parse_results(result_response([row(sectionsNo999='2:1',matchResultStatus='2')]), AT)[0]
        self.assertIsNone(pending['score'])
        self.assertEqual(final['score'],[2,1])
        self.assertEqual(final['status'],'finished')

    def test_cancelled_not_zero_zero(self):
        match=c.parse_results(result_response([row(sectionsNo999='取消',matchResultStatus='0')]), AT)[0]
        self.assertEqual(match['status'],'cancelled')
        self.assertIsNone(match['score'])

    def test_bad_schema_and_duplicates_fail_closed(self):
        for payload in ({'success': False}, {'success': True,'value':{}},fixture_response([row(),row()]),fixture_response([row(matchId=''),]),fixture_response([row(matchTime='bad')])):
            with self.assertRaises(c.SourceError): c.parse_list(payload, AT)

    def test_empty_list_is_valid(self):
        self.assertEqual(c.parse_list(fixture_response([]), AT), [])


class PersistenceTests(unittest.TestCase):
    def test_failure_preserves_exact_good_file(self):
        with tempfile.TemporaryDirectory() as folder:
            out=Path(folder)
            original={'schemaVersion':1,'matches':c.parse_list(fixture_response([row()]),AT),'lastSuccessAt':AT}
            c.atomic_json(out/'matches.json',original)
            before=(out/'matches.json').read_bytes()
            def fail(url): raise c.SourceError('Official source HTTP 567')
            self.assertEqual(c.sync(out, fail, NOW),1)
            self.assertEqual((out/'matches.json').read_bytes(),before)
            self.assertEqual(c.read_json(out/'sync.json',{})['status'],'error')

    def test_partial_sync_keeps_feed_timestamp_and_old_matches(self):
        with tempfile.TemporaryDirectory() as folder:
            out=Path(folder)
            c.atomic_json(out/'matches.json',{'matches':c.parse_list(fixture_response([row()]),AT)})
            c.atomic_json(out/'sync.json',{'feeds':{'fixtures':{'lastSuccessAt':AT,'count':1}}})
            def fetch(url):
                if 'getMatchList' in url: raise c.SourceError('blocked')
                return result_response([])
            self.assertEqual(c.sync(out,fetch,NOW+timedelta(minutes=10)),1)
            self.assertEqual(c.read_json(out/'sync.json',{})['feeds']['fixtures']['lastSuccessAt'],AT)
            self.assertEqual(len(c.read_json(out/'matches.json',{})['matches']),1)

    def test_missing_current_fixture_no_longer_predictable(self):
        old=c.parse_list(fixture_response([row()]), AT)
        merged=c.merge_matches(old,[],[],NOW,True)
        self.assertFalse(merged[0]['inCurrentList'])

    def test_results_merge_by_id_preserves_odds_history(self):
        listed=c.parse_list(fixture_response([row()]),AT)
        first=c.merge_matches([],listed,[],NOW,True)
        results=c.parse_results(result_response([row(sectionsNo999='1:0',matchResultStatus='2')]),AT)
        merged=c.merge_matches(first,[],results,NOW,True)
        self.assertEqual(merged[0]['score'],[1,0])
        self.assertEqual(merged[0]['odds'],[2.1,3.5,3.0])
        self.assertEqual(len(merged[0]['oddsHistory']),1)

    def test_success_and_timestamp(self):
        with tempfile.TemporaryDirectory() as folder:
            out=Path(folder)
            def fetch(url): return fixture_response([row()]) if 'getMatchList' in url else result_response([])
            self.assertEqual(c.sync(out,fetch,NOW),0)
            dataset=c.read_json(out/'matches.json',{})
            self.assertEqual(dataset['lastSuccessAt'],AT)
            self.assertEqual(dataset['matches'][0]['id'],'123')


if __name__ == '__main__': unittest.main()
