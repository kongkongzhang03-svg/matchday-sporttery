'use strict';
// Protocol is frozen in research/score-v3-protocol.md. Never search on test labels.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {create}=require('../site/predictions.js');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const input=read('research/score-v3-input.json'),data=JSON.parse(input),all=data.matches;
const old=JSON.parse(read('site/reports/backtest.json')).parameters;
const day=m=>new Date(m.kickoff).toISOString().slice(0,10);
const splits={warmup:[],development:[],calibration:[],test:[]};
all.forEach(m=>splits[day(m)<'2025-01-01'?'warmup':day(m)<'2025-08-01'?'development':day(m)<'2025-10-01'?'calibration':'test'].push(m));
function predict(matches,params){
 const f=create(all,Date.parse(data.retrievedAt),{...params,includeGrid:true});
 return matches.map(m=>({m,f:f(m)})).filter(r=>r.f.available).map(({m,f})=>({id:m.id,date:day(m),league:m.league,actual:m.score,y:m.score[0]>m.score[1]?0:m.score[0]===m.score[1]?1:2,p:f.rawProbabilities,score:[f.score.home,f.score.away],scoreP:f.score.p,top3:f.alternatives.map(v=>[v.home,v.away]),scoreCandidates:[0,1,2].flatMap(o=>f.grid.filter(v=>v.outcome===o).slice(0,3)),actualP:f.grid.find(v=>v.home===m.score[0]&&v.away===m.score[1])?.p||1e-15}));
}
function metrics(rows){
 if(!rows.length)return null;
 const n=rows.length,bins=Array.from({length:5},(_,i)=>({lower:i/5,upper:(i+1)/5,n:0,confidence:0,hits:0}));
 const scoreBins=Array.from({length:10},(_,i)=>({lower:i/10,upper:(i+1)/10,n:0,confidence:0,hits:0}));
 let correct=0,exact=0,top3=0,logLoss=0,scoreLogLoss=0,brier=0;
 rows.forEach(r=>{const best=r.p.indexOf(Math.max(...r.p)),hit=+(best===r.y),sh=+(String(r.score)===String(r.actual));correct+=hit;exact+=sh;top3+=+r.top3.some(v=>String(v)===String(r.actual));logLoss-=Math.log(Math.max(1e-15,r.p[r.y]));scoreLogLoss-=Math.log(Math.max(1e-15,r.actualP));brier+=r.p.reduce((s,v,i)=>s+(v-+(i===r.y))**2,0);const b=bins[Math.min(4,Math.floor(r.p[best]*5))];b.n++;b.confidence+=r.p[best];b.hits+=hit;const sb=scoreBins[Math.min(9,Math.floor(r.scoreP*10))];sb.n++;sb.confidence+=r.scoreP;sb.hits+=sh;});
 const reliability=bs=>bs.filter(b=>b.n).map(b=>({...b,confidence:b.confidence/b.n,accuracy:b.hits/b.n}));
 const rel=reliability(bins),sr=reliability(scoreBins),ece=bs=>bs.reduce((s,b)=>s+b.n/n*Math.abs(b.accuracy-b.confidence),0);
 return {n,correct,exactHits:exact,accuracy:correct/n,exactScore:exact/n,top3Score:top3/n,logLoss:logLoss/n,scoreLogLoss:scoreLogLoss/n,brier:brier/n,ece:ece(rel),scoreECE:ece(sr),reliability:rel,scoreReliability:sr};
}
const candidates=[];
for(const recent of [8,12,20])for(const shrink of [1,6])for(const goalScale of [.85,1,1.15])for(const rho of [-.15,-.08,0,.08]){
 const parameters={...old,recent,shrink,goalScale,rho,scoreTemperature:1,scoreMode:'modal'};
 candidates.push({parameters,metrics:metrics(predict(splits.development,parameters))});
}
candidates.sort((a,b)=>a.metrics.scoreLogLoss-b.metrics.scoreLogLoss);
const selected=candidates[0].parameters,cal=[];
for(const scoreTemperature of [.85,1,1.15])for(const temperature of [.85,1,1.15])for(const drawBias of [-.2,0,.2]){
 const parameters={...selected,scoreTemperature,temperature,drawBias};
 cal.push({parameters,metrics:metrics(predict(splits.calibration,parameters))});
}
cal.sort((a,b)=>a.metrics.scoreLogLoss-b.metrics.scoreLogLoss);
// Choices are frozen here, before test forecasts and labels are scored.
const parameters=cal[0].parameters,baseline=predict(splits.test,old),test=predict(splits.test,parameters),uncal=predict(splits.test,selected);
if(String(baseline.map(r=>r.id))!==String(test.map(r=>r.id)))throw Error('Different cohorts');
const bm=metrics(baseline),tm=metrics(test),um=metrics(uncal);
const gate=tm.exactScore>bm.exactScore&&tm.scoreLogLoss<bm.scoreLogLoss&&tm.logLoss<bm.logLoss&&tm.ece<bm.ece;
if(process.argv.includes('--scores-only')){console.log(JSON.stringify({parameters,gate,baseline:bm,candidate:tm},null,2));process.exit(0);}
function bootstrap(){
 let seed=20261204;const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
 const groups=Object.values(Object.groupBy(test.map((r,i)=>({r,b:baseline[i]})),v=>v.r.date));
 const deltas={exactScore:[],scoreLogLoss:[],logLoss:[]};
 for(let it=0;it<2000;it++){
  let n=0,exact=0,sl=0,ll=0;
  for(let g=0;g<groups.length;g++)for(const {r,b} of groups[Math.floor(random()*groups.length)]){
   n++;exact+=+(String(r.score)===String(r.actual))-+(String(b.score)===String(b.actual));sl+=Math.log(b.actualP)-Math.log(r.actualP);ll+=Math.log(b.p[b.y])-Math.log(r.p[r.y]);
  }
  deltas.exactScore.push(exact/n);deltas.scoreLogLoss.push(sl/n);deltas.logLoss.push(ll/n);
 }
 return Object.fromEntries(Object.entries(deltas).map(([k,a])=>{a.sort((x,y)=>x-y);return [k,[a[50],a[1949]]];}));
}
const oddsInput=read('research/score-v3-opening-odds.json'),odds=JSON.parse(oddsInput),lookup=new Map(odds.rows.filter(r=>r.opening).map(r=>[r.id,r.opening]));
const norm=a=>{const sum=a.reduce((s,v)=>s+v,0);return a.map(v=>v/sum);};
function mixed(rows,weight){return rows.filter(r=>lookup.has(r.id)).map(r=>{const market=norm(lookup.get(r.id).odds.map(v=>1/v)),p=r.p.map((v,i)=>(1-weight)*v+weight*market[i]);const grid=r.scoreCandidates.map(v=>({...v,p:v.p*p[v.outcome]/r.p[v.outcome]})).sort((a,b)=>b.p-a.p);return {...r,p,actualP:r.actualP*p[r.y]/r.p[r.y],score:[grid[0].home,grid[0].away],scoreP:grid[0].p,top3:grid.slice(0,3).map(v=>[v.home,v.away])};});}
const od=predict(splits.development,parameters),oc=predict(splits.calibration,parameters),ot=predict(splits.test,parameters);
const weights=[0,.25,.5,.75,1].map(weight=>({weight,metrics:metrics(mixed(od,weight))})).filter(v=>v.metrics).sort((a,b)=>a.metrics.logLoss-b.metrics.logLoss);
const weight=weights[0]?.weight??null;
// Odds were not independently time-verified. No market weight can enter deployment.
const marketMetrics=rows=>metrics(rows);
const report={version:'score-v3-replication',inputSHA256:crypto.createHash('sha256').update(input).digest('hex'),oddsSHA256:crypto.createHash('sha256').update(oddsInput).digest('hex'),retrievedAt:data.retrievedAt,parameters,referenceParameters:old,deploymentGatePassed:gate,
 splits:Object.fromEntries(Object.entries(splits).map(([k,a])=>[k,{total:a.length,from:a[0]?.kickoff,to:a.at(-1)?.kickoff}])),development:{candidateCount:candidates.length,selected:candidates[0]},calibration:{candidateCount:cal.length,before:metrics(predict(splits.calibration,selected)),selected:cal[0]},test:{baseline:bm,uncalibrated:um,candidate:tm},pairedDateBootstrap95:bootstrap(),
 byLeague:Object.fromEntries([...new Set(test.map(r=>r.league))].map(l=>[l,{baseline:metrics(baseline.filter(r=>r.league===l)),candidate:metrics(test.filter(r=>r.league===l))}])),
 openingOdds:{scoreMetricsExploratory:true,scoreConstruction:'Mixed WDL marginals with statistical conditional score probabilities; not market-only score prices.',source:'ESPN / provider-labelled opening moneyline',timingVerified:false,requested:odds.rows.length,available:lookup.size,providers:[...new Set([...lookup.values()].map(v=>v.provider))],selectedWeight:weight,development:weights.map(v=>({weight:v.weight,logLoss:v.metrics.logLoss,n:v.metrics.n})),calibration:weight===null?null:marketMetrics(mixed(oc,weight)),test:{model:marketMetrics(mixed(ot,0)),mixed:weight===null?null:marketMetrics(mixed(ot,weight)),market:marketMetrics(mixed(ot,1))},deployedWeight:0},
 limitations:['New historical replication, not prospective: the v2 reference was previously selected on later calendar data.','One retrospective test; deployment gate is not statistical significance. Date-cluster bootstrap intervals are descriptive.','Historical results may have corrections. Completion uses a three-hour heuristic.','ESPN opening fields have no independently verified quote time; this sensitivity cohort is not a time-verified pregame benchmark.','DraftKings prices are not Chinese Sporttery fixed bonuses. Market mixing remains disabled.','The 0–15 goal grid is normalized; higher scores use a tiny floor for evaluation.']};
const verify=process.argv.includes('--verify');
function save(p,body){if(verify){if(read(p)!==body)throw Error('Artifact mismatch '+p);}else fs.writeFileSync(path.join(root,p),body);}
save('site/reports/score-v3.json',JSON.stringify(report,null,2)+'\n');
save('site/score-report.js','window.MATCHDAY_SCORE_RESEARCH = '+JSON.stringify(report)+';\n');
save('research/score-v3-test-predictions.json',JSON.stringify({parameters,baseline,candidate:test},null,2)+'\n');
console.log(JSON.stringify({verified:verify,parameters,gate,baseline:bm,candidate:tm,odds:report.openingOdds},null,2));
