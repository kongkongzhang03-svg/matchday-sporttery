"""Freeze auditable pregame inputs from Git; never reconstruct features from final scores."""
import hashlib
import json
import math
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
import subprocess

ROOT=Path(__file__).resolve().parents[1]
SOURCE='site/data/matches.json'
START=datetime.fromisoformat('2026-12-04T12:00:00+00:00')
END=datetime.fromisoformat('2026-12-07T06:00:00+00:00')
SETTLEMENT='5703649'
FIELDS=('id','league','home','away','kickoff','status','score','odds','oddsProvider','oddsObservedAt','listObservedAt','inCurrentList')
def dt(value): return datetime.fromisoformat(value.replace('Z','+00:00'))
def git(*args): return subprocess.check_output(['git',*args],cwd=ROOT)
def valid_prices(prices):
    return isinstance(prices,list) and len(prices)==3 and all(isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) and v>1 for v in prices)

def eligible_quote(current, archived, at):
    if archived.get('status')!='scheduled' or not archived.get('inCurrentList') or not valid_prices(archived.get('odds')) or not archived.get('oddsProvider'):
        return False
    if any(archived.get(k)!=current.get(k) for k in ('id','kickoff')) or any(archived.get(side,{}).get('id')!=current.get(side,{}).get('id') for side in ('home','away')):
        return False
    try:
        quote=dt(archived['oddsObservedAt']); kickoff=dt(current['kickoff'])
        return kickoff-timedelta(hours=24)<=at<=kickoff-timedelta(minutes=15) and timedelta(0)<at-quote<=timedelta(minutes=30)
    except (ValueError,TypeError,KeyError): return False

def main():
    output=ROOT/'research/outcome-v4-replay-input.json'
    if output.exists():
        print('Frozen replay already exists; not replacing it.');return
    settle_sha=git('rev-parse',SETTLEMENT).decode().strip()
    raw=git('show',settle_sha+':'+SOURCE);settlement=json.loads(raw)
    targets=[m for m in settlement['matches'] if m['status']=='finished' and START<dt(m['kickoff'])<END]
    log=git('log',settle_sha,'--since=2026-12-03T00:00:00Z','--format=%H %cI','--',SOURCE).decode().splitlines()
    commits=sorted([(line.split()[0],dt(line.split()[1])) for line in log],key=lambda v:v[1],reverse=True)
    @lru_cache(maxsize=100)
    def load(sha):
        blob=git('show',sha+':'+SOURCE);data=json.loads(blob)
        return data,{m['id']:m for m in data['matches']},hashlib.sha256(blob).hexdigest()
    snapshots={};rows=[];excluded=[]
    for current in targets:
        kickoff=dt(current['kickoff']);chosen=None
        for sha,at in commits:
            if not kickoff-timedelta(hours=24)<=at<=kickoff-timedelta(minutes=15): continue
            data,lookup,digest=load(sha);archived=lookup.get(current['id'],{})
            if not eligible_quote(current,archived,at): continue
            if sha not in snapshots:
                history=[{k:m.get(k) for k in FIELDS[:7]} for m in data['matches'] if m['status']=='finished']
                snapshots[sha]={'committedAt':at.isoformat(),'sourceObservedAt':data['lastSuccessAt'],'sourceSHA256':digest,'history':history}
            chosen={'id':current['id'],'commit':sha,'match':{k:archived.get(k) for k in FIELDS},'actual':current['score'],'leadMinutes':(kickoff-at).total_seconds()/60,'observedBeforeKickoff':True,'providerQuoteTimestamp':None}
            break
        if chosen: rows.append(chosen)
        else: excluded.append({'id':current['id'],'reason':'No same-event, same-kickoff, complete fresh pregame quote in the prescribed committed window'})
    result={'version':'outcome-v4-replay-input','settlementCommit':settle_sha,'settlementSHA256':hashlib.sha256(raw).hexdigest(),'settlementObservedAt':settlement['lastSuccessAt'],'eligibleCompleted':len(targets),'excluded':excluded,'snapshots':snapshots,'rows':rows}
    output.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    print(json.dumps({'eligible':len(targets),'archivedInputs':len(rows),'snapshots':len(snapshots),'excluded':len(excluded),'providers':sorted(set(r['match']['oddsProvider'] for r in rows))}))

if __name__=='__main__':main()
