"""Public ESPN football snapshots. Missing data stays missing; failed partitions retain data."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import gzip
import json
import math
import os
from pathlib import Path
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CST = timezone(timedelta(hours=8))
LEAGUES = {'eng.1': '英超', 'esp.1': '西甲', 'ger.1': '德甲', 'ita.1': '意甲', 'fra.1': '法甲'}
API = 'https://site.api.espn.com/apis/site/v2/sports/soccer/'
SOURCE = {'id': 'espn', 'name': 'ESPN', 'url': 'https://www.espn.com/soccer/scoreboard'}
MAX_SNAPSHOTS = 144


class SourceError(Exception):
    pass


def read_json(path, fallback):
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else fallback


def atomic_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix('.json.tmp')
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    os.replace(temporary, path)


def date_value(value):
    dt = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    if dt.tzinfo is None:
        raise SourceError('Source timestamp lacks timezone')
    return dt


def decimal_odds(value):
    """American moneyline to decimal, never infer prices from a handicap or a score."""
    try:
        price = float(value)
        if isinstance(value, bool) or not math.isfinite(price) or abs(price) < 100:
            return None
        result = 1 + (price / 100 if price > 0 else 100 / abs(price))
        return round(result, 6) if result < 10000 else None
    except (ValueError, TypeError):
        return None


def market(offers):
    for offer in offers or []:
        if not isinstance(offer, dict):
            continue
        lines = offer.get('moneyline') or {}
        prices = [decimal_odds(((lines.get(k) or {}).get('close') or {}).get('odds')) for k in ('home', 'draw', 'away')]
        if not all(prices):
            prices = [decimal_odds((offer.get(k) or {}).get('moneyLine')) for k in ('homeTeamOdds', 'drawOdds', 'awayTeamOdds')]
        if all(prices):
            return prices, str((offer.get('provider') or {}).get('name') or '未标明提供方')
    return None, None


def probability(prices):
    if not prices:
        return None
    weights = [1 / p for p in prices]
    values = [round(100 * p / sum(weights), 1) for p in weights]
    i = values.index(max(values))
    values[i] = round(values[i] + 100 - sum(values), 1)
    return values


def score_value(value):
    if isinstance(value, dict):
        value = value.get('value')
    try:
        number = float(value)
        return int(number) if math.isfinite(number) and number.is_integer() and 0 <= number < 100 else None
    except (ValueError, TypeError):
        return None


def statistics(home, away):
    result = {}
    for key, name in [('possession', 'possessionPct'), ('shots', 'totalShots'), ('shotsOnTarget', 'shotsOnTarget'), ('corners', 'wonCorners')]:
        values = []
        for team in (home, away):
            raw = next((s.get('displayValue') for s in team.get('statistics', []) if s.get('name') == name), None)
            try:
                number = float(str(raw).rstrip('%'))
                values.append(number if math.isfinite(number) and 0 <= number <= (100 if key == 'possession' else 1000) else None)
            except (ValueError, TypeError):
                values.append(None)
        result[key] = values if all(v is not None for v in values) else None
    return result


def parse_scoreboard(payload, league, partition, at):
    if not isinstance(payload, dict) or not isinstance(payload.get('events'), list):
        raise SourceError('ESPN response is missing events')
    declared = [v.get('slug') for v in payload.get('leagues', [])]
    if league not in declared:
        raise SourceError('ESPN returned an unexpected league')
    matches, seen = [], set()
    for event in payload['events']:
        identifier = str(event.get('id', ''))
        if not identifier.isdigit() or identifier in seen:
            raise SourceError('Missing or duplicate ESPN event id')
        seen.add(identifier)
        competitions = event.get('competitions')
        if not isinstance(competitions, list) or len(competitions) != 1:
            raise SourceError('Unsupported event competition structure')
        game = competitions[0]
        competitors = game.get('competitors', [])
        home = next((v for v in competitors if v.get('homeAway') == 'home'), None)
        away = next((v for v in competitors if v.get('homeAway') == 'away'), None)
        if not home or not away or len(competitors) != 2:
            raise SourceError('Home/away identities missing')
        teams = []
        for competitor in (home, away):
            team = competitor.get('team') or {}
            if not team.get('id') or not team.get('displayName'):
                raise SourceError('Team identity missing')
            teams.append({'id': 'espn:' + str(team['id']), 'name': str(team['displayName'])})
        status = game.get('status') or event.get('status') or {}
        kind = status.get('type') or {}
        name = kind.get('name', '')
        scores = [score_value(home.get('score')), score_value(away.get('score'))]
        valid_score = all(v is not None for v in scores)
        state = 'unconfirmed'
        if name == 'STATUS_FULL_TIME' and kind.get('completed') is True and valid_score:
            state = 'finished'
        elif name in ('STATUS_CANCELED', 'STATUS_CANCELLED'):
            state = 'cancelled'
        elif name == 'STATUS_POSTPONED':
            state = 'postponed'
        elif kind.get('state') == 'in':
            state = 'live'
        elif name == 'STATUS_SCHEDULED' and game.get('timeValid') is not False:
            state = 'scheduled'
        prices, provider = market(game.get('odds'))
        kickoff = date_value(game.get('date') or event.get('date')).astimezone(CST).isoformat()
        matches.append({
            'id': 'espn:' + identifier, 'number': '#' + identifier,
            'league': LEAGUES[league], 'leagueId': league, 'partition': partition,
            'home': teams[0], 'away': teams[1], 'kickoff': kickoff,
            'source': 'https://www.espn.com/soccer/match/_/gameId/' + identifier,
            'sourceName': 'ESPN', 'observedAt': at, 'status': state,
            'rawStatus': name, 'displayClock': str(status.get('displayClock') or ''),
            'score': scores if state in ('finished', 'live') and valid_score else None,
            'statistics': statistics(home, away) if state in ('finished', 'live') else None,
            'inCurrentList': state == 'scheduled', 'listObservedAt': at,
            'resultObservedAt': at if state == 'finished' else None,
            'odds': prices, 'oddsProvider': provider, 'oddsMarket': '常规时间胜平负（1X2）',
            'oddsObservedAt': at if prices else None, 'oddsSourceUpdatedAt': None,
            'probability': probability(prices),
        })
    return matches


def fetch_json(url):
    for attempt in range(2):
        try:
            request = Request(url, headers={'User-Agent': 'MatchdayDashboard/1.0', 'Accept': 'application/json', 'Accept-Encoding': 'identity'})
            with urlopen(request, timeout=20) as response:
                raw = response.read(8_000_001)
                if len(raw) > 8_000_000:
                    raise SourceError('ESPN payload exceeds 8 MB')
                if raw.startswith(b'\x1f\x8b'):
                    raw = gzip.decompress(raw)
                if len(raw) > 8_000_000:
                    raise SourceError('ESPN decoded payload exceeds 8 MB')
                return json.loads(raw.decode('utf-8-sig'))
        except HTTPError as exc:
            if exc.code not in (500, 502, 503, 504) or attempt:
                raise SourceError('ESPN HTTP ' + str(exc.code)) from exc
        except (URLError, TimeoutError, OSError) as exc:
            if attempt:
                raise SourceError('ESPN network failure: ' + type(exc).__name__) from exc
        except (ValueError, UnicodeError) as exc:
            raise SourceError('ESPN returned invalid JSON') from exc
        time.sleep(2)
    raise SourceError('ESPN unavailable')


def month_shift(dt, offset):
    index = dt.year * 12 + dt.month - 1 + offset
    return datetime(index // 12, index % 12 + 1, 1, tzinfo=timezone.utc)


def sync(output, fetcher=fetch_json, now=None, leagues=None, history_months=12):
    now = now or datetime.now(timezone.utc)
    at, current = now.isoformat(timespec='seconds'), now.strftime('%Y%m')
    leagues = leagues or LEAGUES
    old = read_json(output / 'matches.json', {})
    health = read_json(output / 'sync.json', {})
    if old.get('source', {}).get('id') != 'espn':
        old, health = {}, {}
    months = [month_shift(now, n).strftime('%Y%m') for n in range(-history_months, 1)]
    if month_shift(now, 1) - now < timedelta(days=7):
        months.append(month_shift(now, 1).strftime('%Y%m'))
    partitions, tasks = {}, []
    for month in months:
        for league in leagues:
            key = league + ':' + month
            previous = health.get('partitions', {}).get(key, {})
            interval = timedelta(days=1 if month == month_shift(now, -1).strftime('%Y%m') else 7)
            age = now - date_value(previous['lastSuccessAt']) if previous.get('lastSuccessAt') else timedelta(days=999)
            partitions[key] = dict(previous)
            if month >= current or age >= interval or previous.get('status') != 'ok':
                tasks.append((key, league, API + league + '/scoreboard?dates=' + month))

    def collect(task):
        key, league, url = task
        try:
            records = parse_scoreboard(fetcher(url), league, key, at)
            return key, records, {'status': 'ok', 'lastAttemptAt': at, 'lastSuccessAt': at, 'count': len(records), 'url': url, 'error': None}
        except (SourceError, ValueError, KeyError, TypeError, AttributeError) as exc:
            previous = partitions[key]
            return key, None, {**previous, 'status': 'error', 'lastAttemptAt': at, 'url': url, 'error': str(exc)[:200]}

    with ThreadPoolExecutor(max_workers=3) as pool:
        outcomes = list(pool.map(collect, tasks))
    successful = {key for key, records, _ in outcomes if records is not None}
    previous_matches = {m['id']: m for m in old.get('matches', [])}
    merged = {k: v for k, v in previous_matches.items() if v.get('partition') in partitions and v.get('partition') not in successful}
    for key, records, status in outcomes:
        partitions[key] = status
        for match in records or []:
            previous = previous_matches.get(match['id'], {})
            history = previous.get('oddsHistory', [])
            if match['odds'] and match['status'] == 'scheduled' and date_value(match['kickoff']) > now:
                if previous.get('oddsProvider') != match['oddsProvider']:
                    history = []
                if not history or history[-1]['at'] != at:
                    history = history + [{'at': at, 'odds': match['odds']}]
            elif match['status'] == 'finished' and not match['odds'] and previous.get('odds'):
                for field in ('odds', 'oddsProvider', 'oddsObservedAt', 'probability'):
                    match[field] = previous.get(field)
            match['oddsHistory'] = history[-MAX_SNAPSHOTS:]
            merged[match['id']] = match
    matches = sorted(merged.values(), key=lambda m: (m['kickoff'], m['id']))
    if successful:
        dataset = {'schemaVersion': 1, 'source': SOURCE, 'lastSuccessAt': at,
                   'coverage': {'historyFrom': month_shift(now, -history_months).date().isoformat(),
                                'leagues': [LEAGUES[k] for k in leagues], 'note': '覆盖五大联赛及最近 12 个完整月份；历史交锋仅限本采集范围。'},
                   'matches': matches}
        atomic_json(output / 'matches.json', dataset)

    def feed(keys, count, label):
        good = all(partitions[k].get('status') == 'ok' for k in keys)
        successes = [partitions[k].get('lastSuccessAt') for k in keys]
        errors = [k + ': ' + str(partitions[k].get('error', '等待采集')) for k in keys if partitions[k].get('status') != 'ok']
        return {'status': 'ok' if good else 'error', 'lastAttemptAt': at,
                'lastSuccessAt': min(successes) if all(successes) else None,
                'count': count, 'name': label, 'error': '; '.join(errors)[:600] or None}

    current_keys = [k for k in partitions if k.split(':')[1] >= current]
    feeds = {
        'fixtures': feed(current_keys, sum(m['status'] in ('scheduled', 'live') for m in matches), 'ESPN 赛程'),
        'results': feed(list(partitions), sum(m['status'] == 'finished' for m in matches), 'ESPN 历史赛果'),
        'odds': feed(current_keys, sum(m['status'] == 'scheduled' and bool(m['odds']) for m in matches), 'ESPN 展示的赔率'),
    }
    statuses = [v['status'] for v in partitions.values()]
    status = 'ok' if all(s == 'ok' for s in statuses) else 'partial' if successful else 'error'
    result = {'schemaVersion': 1, 'source': SOURCE, 'lastAttemptAt': at, 'status': status,
              'expectedIntervalMinutes': 10, 'staleAfterMinutes': 30, 'feeds': feeds, 'partitions': partitions,
              'note': '每 10 分钟检查当月赛程；历史月份缓存并定期复核。上游未提供赔率的比赛保持缺失。'}
    atomic_json(output / 'sync.json', result)
    print(json.dumps({'status': status, 'requests': len(tasks), 'matches': len(matches), 'counts': {k: v['count'] for k, v in feeds.items()},
                      'errors': [v['error'] for v in partitions.values() if v.get('error')]}, ensure_ascii=True))
    return 0 if status == 'ok' else 1


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, default=ROOT / 'site/data')
    args = parser.parse_args()
    raise SystemExit(sync(args.output))
