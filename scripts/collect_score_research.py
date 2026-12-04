"""One-off, cached historical research collection; never called by 10-minute sync."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
import argparse
from fetch_espn import API, LEAGUES, fetch_json, parse_scoreboard, decimal_odds, date_value

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.tools' / 'score-research-cache'

def cached(url, key):
    path = CACHE / (key + '.json')
    if path.exists():
        return json.loads(path.read_text(encoding='utf-8'))
    value = fetch_json(url)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')
    return value

def opening(payload):
    for offer in payload.get('pickcenter') or []:
        lines = offer.get('moneyline') or {}
        prices = [decimal_odds(((lines.get(k) or {}).get('open') or {}).get('odds')) for k in ('home','draw','away')]
        if all(prices) and (offer.get('provider') or {}).get('name') and 'live' not in offer['provider']['name'].lower():
            return {'odds': prices, 'provider': (offer.get('provider') or {}).get('name'), 'quoteType': 'source-labelled-opening', 'quoteAt': None}
    return None

def core_opening(payload):
    for offer in payload.get('items') or []:
        name=(offer.get('provider') or {}).get('name')
        if not name or 'live' in name.lower():
            continue
        legs=[((offer.get('homeTeamOdds') or {}).get('open') or {}).get('moneyLine'),
              (offer.get('open') or {}).get('draw'),
              ((offer.get('awayTeamOdds') or {}).get('open') or {}).get('moneyLine')]
        prices=[decimal_odds((v or {}).get('american')) for v in legs]
        if all(prices):
            return {'odds':prices,'provider':name,'quoteType':'source-labelled-opening','quoteAt':None}
    return None

def main():
    parser = argparse.ArgumentParser(); parser.add_argument('--odds', action='store_true')
    parser.add_argument('--replace-odds', action='store_true', help='Explicitly replace the frozen odds input; invalidates report hashes')
    args = parser.parse_args()
    at = datetime.now(timezone.utc).isoformat()
    target = ROOT / 'research' / 'score-v3-input.json'
    if not target.exists():
        months = [f'{y}{m:02}' for y in (2024,2025) for m in range(1,13) if '202408' <= f'{y}{m:02}' <= '202511']
        tasks = [(league, month) for league in LEAGUES for month in months]
        def month_rows(item):
            league, month = item
            url = API + league + '/scoreboard?dates=' + month + '&limit=1000'
            rows = parse_scoreboard(cached(url,league+'-'+month),league,league+':'+month,at)
            return [m for m in rows if m['status']=='finished']
        matches = {}
        with ThreadPoolExecutor(max_workers=3) as pool:
            for i, rows in enumerate(pool.map(month_rows,tasks)):
                for m in rows:
                    matches[m['id']] = {k:m.get(k) for k in ('id','league','home','away','kickoff','status','score')}
                if i%10==0: print('partitions',i+1,'/',len(tasks),flush=True)
        result = {'source':'ESPN scoreboard', 'retrievedAt':at, 'matches':sorted(matches.values(),key=lambda m:(m['kickoff'],m['id']))}
        target.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
        print('frozen matches',len(matches),flush=True)
    if args.odds:
        if (ROOT/'research'/'score-v3-opening-odds.json').exists() and not args.replace_odds:
            print('Frozen opening-odds input already exists; use offline --verify to reproduce. No replacement performed.')
            return
        matches = json.loads(target.read_text(encoding='utf-8'))['matches']
        cohort = [m for m in matches if m['league']=='英超' and '2025-01-01' <= date_value(m['kickoff']).astimezone(timezone.utc).date().isoformat() < '2025-12-01']
        def quote(m):
            url = API+'eng.1/summary?event='+m['id'].split(':')[1]
            try:
                payload=cached(url,'odds-'+m['id'].replace(':','-'))
                if str((payload.get('header') or {}).get('id')) != m['id'].split(':')[1]:
                    raise ValueError('ESPN returned an unexpected event ID')
                data = opening(payload)
                if data is None:
                    event=m['id'].split(':')[1]
                    url=f'https://sports.core.api.espn.com/v2/sports/soccer/leagues/eng.1/events/{event}/competitions/{event}/odds'
                    data=core_opening(cached(url,'core-odds-'+event))
                return {'id':m['id'],'url':url,'retrievedAt':at,'opening':data}
            except Exception as exc:
                return {'id':m['id'],'url':url,'retrievedAt':at,'opening':None,'error':type(exc).__name__}
        rows=[]
        with ThreadPoolExecutor(max_workers=3) as pool:
            for i,row in enumerate(pool.map(quote,cohort)):
                rows.append(row)
                if i%40==0: print('odds',i+1,'/',len(cohort),flush=True)
        (ROOT/'research'/'score-v3-opening-odds.json').write_text(json.dumps({'timingVerified':False,'rows':rows},ensure_ascii=False,separators=(',',':')),encoding='utf-8')
        print('opening prices',sum(bool(r['opening']) for r in rows),'/',len(rows),flush=True)

if __name__=='__main__': main()
