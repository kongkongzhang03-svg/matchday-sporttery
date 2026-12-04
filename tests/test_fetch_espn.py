"""Synthetic ESPN contracts; never published as real matches."""
import copy
import importlib.util
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

spec = importlib.util.spec_from_file_location('espn', Path(__file__).resolve().parents[1] / 'scripts/fetch_espn.py')
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
AT = '2026-12-04T05:00:00+00:00'
NOW = datetime.fromisoformat(AT)


def offer():
    return {'provider': {'name': 'Test provider'}, 'moneyline': {
        'home': {'close': {'odds': '+235'}}, 'draw': {'close': {'odds': '+285'}},
        'away': {'close': {'odds': '-125'}}}}


def payload(state='STATUS_SCHEDULED', completed=False, event_id='123'):
    home = {'homeAway': 'home', 'team': {'id': '1', 'displayName': 'Test home'}, 'score': '0',
            'statistics': [{'name': 'possessionPct', 'displayValue': '56.6'}, {'name': 'totalShots', 'displayValue': '0'}]}
    away = {'homeAway': 'away', 'team': {'id': '2', 'displayName': 'Test away'}, 'score': '0',
            'statistics': [{'name': 'possessionPct', 'displayValue': '43.4'}, {'name': 'totalShots', 'displayValue': '2'}]}
    return {'leagues': [{'slug': 'eng.1'}], 'events': [{'id': event_id, 'date': '2026-12-05T20:00Z',
        'competitions': [{'competitors': [away, home], 'odds': [None, offer()],
                          'status': {'type': {'name': state, 'completed': completed, 'state': 'post' if completed else 'pre'}}}]}]}


def parse(p):
    return c.parse_scoreboard(p, 'eng.1', 'eng.1:202612', AT)[0]


class ESPNNormalizationTests(unittest.TestCase):
    def test_american_prices_and_invalid_values(self):
        self.assertEqual(c.decimal_odds('+235'), 3.35)
        self.assertEqual(c.decimal_odds('-125'), 1.8)
        self.assertEqual(c.decimal_odds('-100'), 2)
        for value in ('NaN', 'Infinity', 0, 50, -50, True, None):
            self.assertIsNone(c.decimal_odds(value))

    def test_home_away_order_timezone_and_pregame_zero_score(self):
        m = parse(payload())
        self.assertEqual(m['home']['name'], 'Test home')
        self.assertEqual(m['kickoff'], '2026-12-06T04:00:00+08:00')
        self.assertIsNone(m['score'])
        self.assertIsNone(m['statistics'])
        self.assertEqual(m['odds'], [3.35, 3.85, 1.8])
        self.assertAlmostEqual(sum(m['probability']), 100)

    def test_partial_markets_and_opening_prices_are_not_combined(self):
        first, second = offer(), offer()
        first['moneyline']['draw'] = {'open': {'odds': '+200'}}
        second['moneyline']['home'] = {}
        self.assertEqual(c.market([None, first, second]), (None, None))
        self.assertEqual(c.market([{'homeTeamOdds': {'moneyLine': 150}, 'drawOdds': {'moneyLine': 200}, 'awayTeamOdds': {'moneyLine': -100}}])[0], [2.5, 3, 2])

    def test_only_confirmed_regulation_result_settles(self):
        for name, completed in [('STATUS_FULL_TIME', False), ('STATUS_FINAL_AET', True), ('STATUS_FINAL_PEN', True)]:
            self.assertNotEqual(parse(payload(name, completed))['status'], 'finished')
        m = parse(payload('STATUS_FULL_TIME', True))
        self.assertEqual(m['score'], [0, 0])
        self.assertEqual(m['statistics']['shots'], [0, 2])
        self.assertEqual(m['statistics']['possession'], [56.6, 43.4])
        self.assertIsNone(m['statistics']['corners'])

    def test_missing_final_score_never_becomes_zero(self):
        p = payload('STATUS_FULL_TIME', True)
        p['events'][0]['competitions'][0]['competitors'][0]['score'] = None
        self.assertIsNone(parse(p)['score'])
        self.assertEqual(parse(p)['status'], 'unconfirmed')

    def test_live_and_postponed_states(self):
        p = payload('STATUS_IN_PROGRESS')
        p['events'][0]['competitions'][0]['status']['type']['state'] = 'in'
        self.assertEqual(parse(p)['status'], 'live')
        self.assertFalse(parse(payload('STATUS_POSTPONED'))['inCurrentList'])
        self.assertEqual(parse(payload('STATUS_CANCELED'))['status'], 'cancelled')

    def test_wrong_league_and_duplicate_ids_fail_closed(self):
        p = payload()
        p['events'] *= 2
        with self.assertRaises(c.SourceError): parse(p)
        p = payload(); p['leagues'] = [{'slug': 'esp.1'}]
        with self.assertRaises(c.SourceError): parse(p)


class ESPNCollectionTests(unittest.TestCase):
    def test_history_is_cached_current_month_refreshes(self):
        calls = []
        def fetch(url):
            calls.append(url)
            return payload() if url.endswith('202612') else {'leagues': [{'slug': 'eng.1'}], 'events': []}
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            self.assertEqual(c.sync(out, fetch, NOW, {'eng.1': '英超'}, 2), 0)
            self.assertEqual(len(calls), 3)
            calls.clear()
            c.sync(out, fetch, NOW + timedelta(minutes=10), {'eng.1': '英超'}, 2)
            self.assertEqual(len(calls), 1)
            self.assertIn('202612', calls[0])

    def test_failure_preserves_snapshot_and_timestamp(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            c.sync(out, lambda _: payload(), NOW, {'eng.1': '英超'}, 0)
            previous = (out / 'matches.json').read_bytes()
            def fail(_): raise c.SourceError('HTTP 503')
            self.assertEqual(c.sync(out, fail, NOW + timedelta(minutes=10), {'eng.1': '英超'}, 0), 1)
            self.assertEqual((out / 'matches.json').read_bytes(), previous)
            self.assertEqual(c.read_json(out / 'sync.json', {})['feeds']['fixtures']['lastSuccessAt'], AT)

    def test_finished_match_retains_observed_pregame_quote_time(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            c.sync(out, lambda _: payload(), NOW, {'eng.1': '英超'}, 0)
            final = payload('STATUS_FULL_TIME', True)
            final['events'][0]['competitions'][0]['odds'] = [None]
            c.sync(out, lambda _: final, NOW + timedelta(days=3), {'eng.1': '英超'}, 0)
            m = c.read_json(out / 'matches.json', {})['matches'][0]
            self.assertEqual(m['oddsObservedAt'], AT)
            self.assertEqual(m['oddsProvider'], 'Test provider')
            self.assertEqual(m['status'], 'finished')
            self.assertEqual(len(m['oddsHistory']), 1)

    def test_missing_current_quote_disables_prediction(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            c.sync(out, lambda _: payload(), NOW, {'eng.1': '英超'}, 0)
            p = payload(); p['events'][0]['competitions'][0]['odds'] = []
            c.sync(out, lambda _: p, NOW + timedelta(minutes=10), {'eng.1': '英超'}, 0)
            self.assertIsNone(c.read_json(out / 'matches.json', {})['matches'][0]['odds'])


if __name__ == '__main__': unittest.main()
