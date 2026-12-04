// Reproducible, date-grouped walk-forward evaluation. Never select using final test results.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {create}=require('../site/predictions.js');
const root=path.resolve(__dirname,'..');
const inputPath=path.join(root,'research/backtest-input.json');
if(!fs.existsSync(inputPath)){
  const source=JSON.parse(fs.readFileSync(path.join(root,'site/data/matches.json'),'utf8'));
  const matches=source.matches.filter(m=>m.status==='finished').map(m=>Object.fromEntries(['id','league','home','away','kickoff','status','score','odds','oddsObservedAt','listObservedAt','oddsProvider'].map(k=>[k,m[k]])));
  fs.mkdirSync(path.dirname(inputPath),{recursive:true});fs.writeFileSync(inputPath,JSON.stringify({source:source.source,asOf:source.lastSuccessAt,matches}));
}
const input=fs.readFileSync(inputPath),dataset=JSON.parse(input),all=dataset.matches.sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff)||a.id.localeCompare(b.id));
const day=m=>new Date(m.kickoff).toISOString().slice(0,10);
const boundaries=[.2,.55,.75].map(q=>day(all[Math.floor(all.length*q)]));
const groups={warmup:[],tuning:[],calibration:[],test:[]};
all.forEach(m=>groups[day(m)<boundaries[0]?'warmup':day(m)<boundaries[1]?'tuning':day(m)<boundaries[2]?'calibration':'test'].push(m));
const baseline={recent:5,shrink:3,h2hWeight:.1,marketWeight:0,temperature:1,drawBias:0};
function predict(rows,params){
  const forecast=create(all,Date.parse(dataset.asOf),params);
  return rows.map(m=>({m,f:forecast(m)})).filter(r=>r.f.available).map(({m,f})=>({id:m.id,date:m.kickoff,league:m.league,y:m.score[0]>m.score[1]?0:m.score[0]===m.score[1]?1:2,actual:m.score,p:f.rawProbabilities,score:[f.score.home,f.score.away],top3:f.alternatives.map(v=>[v.home,v.away])}));
}
function metrics(rows){
  if(!rows.length)throw Error('Empty evaluation split');
  let correct=0,loss=0,brier=0,exact=0,top3=0;
  const bins=Array.from({length:5},(_,i)=>({lower:i/5,upper:(i+1)/5,n:0,confidence:0,correct:0}));
  rows.forEach(r=>{const pred=r.p.indexOf(Math.max(...r.p)),hit=pred===r.y?1:0,conf=r.p[pred];correct+=hit;loss-=Math.log(Math.max(r.p[r.y],1e-12));brier+=r.p.reduce((s,v,i)=>s+(v-(i===r.y?1:0))**2,0);exact+=Number(String(r.score)===String(r.actual));top3+=Number(r.top3.some(v=>String(v)===String(r.actual)));const bin=bins[Math.min(4,Math.floor(conf*5))];bin.n++;bin.confidence+=conf;bin.correct+=hit;});
  const n=rows.length,accuracy=correct/n,z=1.96,center=(accuracy+z*z/(2*n))/(1+z*z/n),half=z*Math.sqrt(accuracy*(1-accuracy)/n+z*z/(4*n*n))/(1+z*z/n);
  const reliability=bins.map(b=>({...b,confidence:b.n?b.confidence/b.n:null,accuracy:b.n?b.correct/b.n:null}));
  return {n,correct,accuracy,accuracyCI95:[center-half,center+half],logLoss:loss/n,brier:brier/n,ece:reliability.reduce((s,b)=>s+(b.n?b.n/n*Math.abs(b.confidence-b.accuracy):0),0),exactScore:exact/n,top3Score:top3/n,reliability};
}
const candidates=[];
for(const recent of [5,8,12])for(const shrink of [1,3,6,12])for(const h2hWeight of [0,.1,.2]){
 const params={...baseline,recent,shrink,h2hWeight};const rows=predict(groups.tuning,params);candidates.push({params,metrics:metrics(rows)});
}
candidates.sort((a,b)=>a.metrics.logLoss-b.metrics.logLoss);
const selected=candidates[0].params,calRows=predict(groups.calibration,selected),calCandidates=[];
for(const temperature of [.7,.85,1,1.15,1.3,1.6,2])for(const drawBias of [-.4,-.2,0,.2,.4,.6]){
 const rows=calRows.map(r=>{let p=r.p.map((v,i)=>Math.exp(Math.log(v)/temperature+(i===1?drawBias:0)));const total=p.reduce((s,v)=>s+v,0);return {...r,p:p.map(v=>v/total)};});
 calCandidates.push({params:{...selected,temperature,drawBias},logLoss:metrics(rows).logLoss});
}
calCandidates.sort((a,b)=>a.logLoss-b.logLoss);
const parameters=calCandidates[0].params;
// Model selection is now finished. Test labels are first consulted below.
const testRows=predict(groups.test,parameters),originalRows=predict(groups.test,baseline),uncalRows=predict(groups.test,selected);
if(String(testRows.map(r=>r.id))!==String(originalRows.map(r=>r.id)))throw Error('Unequal test cohorts');
const heldout={baseline:metrics(originalRows),optimizedUncalibrated:metrics(uncalRows),deployed:metrics(testRows)};
const leaguePriorRows=testRows.map(r=>{const past=all.filter(m=>m.id!==r.id&&m.league===r.league&&Date.parse(m.kickoff)+10800000<Date.parse(r.date));const counts=[1,1,1];past.forEach(m=>counts[m.score[0]>m.score[1]?0:m.score[0]===m.score[1]?1:2]++);const total=counts.reduce((s,v)=>s+v,0);return {...r,p:counts.map(v=>v/total)};});
const prior=metrics(leaguePriorRows);delete prior.exactScore;delete prior.top3Score;
heldout.leaguePrior=prior;
const sourceOdds=all.filter(m=>m.odds&&Date.parse(m.oddsObservedAt)<Date.parse(m.kickoff)).length;
const report={version:'chronological-v2',asOf:dataset.asOf,inputSHA256:crypto.createHash('sha256').update(input).digest('hex'),parameters,
 protocol:'UTC date blocks: first 20% warmup, next 35% weight tuning (log loss), next 20% calibration (log loss), final 25% untouched test. Each forecast uses only earlier matches with a 3-hour completion buffer. Earlier test outcomes can inform later test forecasts, but never parameter selection.',
 splits:Object.fromEntries(Object.entries(groups).map(([k,rows])=>[k,{total:rows.length,from:rows[0]?.kickoff,to:rows.at(-1)?.kickoff}])),
 tuning:{candidates:candidates.length,best:candidates[0],baseline:candidates.find(c=>c.params.recent===5&&c.params.shrink===3&&c.params.h2hWeight===.1),leaderboard:candidates.slice(0,5)},
 calibration:{n:calRows.length,candidates:calCandidates.length,before:metrics(calRows).logLoss,after:calCandidates[0].logLoss},
 heldout,byLeague:Object.fromEntries([...new Set(testRows.map(r=>r.league))].map(l=>[l,metrics(testRows.filter(r=>r.league===l))])),
 historicalOddsEligible:sourceOdds,alwaysHomeAccuracy:testRows.filter(r=>r.y===0).length/testRows.length,
 limitations:['Historical results are a current corrected archive, not timestamped original releases.','No verified historical pregame odds: odds blending is disabled, not optimized or backtested.','Evaluation covers all eligible historical league matches, not a historically verified offered-odds subset.','Test set is single chronological holdout; parameters may not generalize across seasons.','Outcome calibration does not independently validate exact-score probabilities.','Confidence intervals are descriptive Wilson intervals; match dependence may make them optimistic.']};
const verify=process.argv.includes('--verify');
function writeOrVerify(file,body){if(verify){if(fs.readFileSync(file,'utf8')!==body)throw Error('Backtest artifact mismatch: '+file);}else fs.writeFileSync(file,body);}
fs.mkdirSync(path.join(root,'site/reports'),{recursive:true});
writeOrVerify(path.join(root,'site/reports/backtest.json'),JSON.stringify(report,null,2)+'\n');
writeOrVerify(path.join(root,'site/model-report.js'),'window.MATCHDAY_MODEL = '+JSON.stringify(report)+';\n');
writeOrVerify(path.join(root,'research/test-predictions.json'),JSON.stringify({parameters,rows:testRows},null,2)+'\n');
console.log(JSON.stringify({verified:verify,parameters,testCount:heldout.deployed.n,baselineAccuracy:heldout.baseline.accuracy,accuracy:heldout.deployed.accuracy,logLoss:heldout.deployed.logLoss,calibration:report.calibration}));
