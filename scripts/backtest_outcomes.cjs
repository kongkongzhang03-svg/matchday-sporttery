'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {create,blendOutcomes}=require('../site/predictions.js');
const {metrics,pairedBootstrap}=require('./outcome_metrics.cjs');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const historyText=read('research/score-v3-input.json'),oddsText=read('research/score-v3-opening-odds.json'),history=JSON.parse(historyText),quotes=JSON.parse(oddsText);
const baseline=JSON.parse(read('site/reports/backtest.json')).parameters;
const norm=p=>{const sum=p.reduce((a,b)=>a+b,0);return p.map(v=>v/sum);};
const market=new Map(quotes.rows.filter(r=>r.opening).map(r=>[r.id,norm(r.opening.odds.map(v=>1/v))]));
const day=m=>new Date(m.kickoff).toISOString().slice(0,10),y=m=>m.score[0]>m.score[1]?0:m.score[0]===m.score[1]?1:2;
const dev=history.matches.filter(m=>day(m)>='2025-01-01'&&day(m)<'2025-08-01'&&market.has(m.id));
const cal=history.matches.filter(m=>day(m)>='2025-08-01'&&day(m)<'2025-12-01'&&market.has(m.id));
function features(rows,params){const f=create(history.matches,Date.parse(history.retrievedAt),{...params,marketWeight:0,temperature:1,drawBias:0,includeStatistical:true});return rows.flatMap(m=>{const r=f(m);return r.available?[{id:m.id,date:day(m),y:y(m),statistical:r.statisticalProbabilities,market:market.get(m.id)}]:[];});}
const transform=(rows,params)=>rows.map(r=>({...r,p:blendOutcomes(r.statistical,r.market,params)}));
const candidates=[];
for(const recent of [8,12,20])for(const shrink of [1,6]){
 const base={...baseline,recent,shrink,h2hWeight:0};const rows=features(dev,base);
 for(const marketWeight of [0,.25,.5,.75,1]){const parameters={...base,marketWeight};candidates.push({parameters,metrics:metrics(transform(rows,parameters))});}
}
candidates.sort((a,b)=>a.metrics.logLoss-b.metrics.logLoss);
const selected=candidates[0].parameters,calFeatures=features(cal,selected),before=metrics(transform(calFeatures,selected)),calibrators=[];
for(const temperature of [.8,.9,1,1.1,1.25])for(const drawBias of [-.3,-.15,0,.15,.3]){
 const parameters={...selected,temperature,drawBias};calibrators.push({parameters,metrics:metrics(transform(calFeatures,parameters))});
}
calibrators.sort((a,b)=>a.metrics.logLoss-b.metrics.logLoss);
const calibrationApplied=before.logLoss-calibrators[0].metrics.logLoss>=.005;
const parameters=calibrationApplied?calibrators[0].parameters:selected;
// Parameters are now frozen. No new test label has been loaded above this line.
const replayText=read('research/outcome-v4-replay-input.json'),replay=JSON.parse(replayText),test=[],excluded=[];
for(const row of replay.rows){
 const snapshot=replay.snapshots[row.commit],now=Date.parse(snapshot.committedAt),m=row.match,at=Date.parse(m.oddsObservedAt),kickoff=Date.parse(m.kickoff);
 if(!(now<=kickoff-900000&&now>=kickoff-86400000&&at<now&&now-at<=1800000&&m.status==='scheduled'))throw Error('Invalid archived quote timing');
 const old=create(snapshot.history,now,baseline)(m),plain=create(snapshot.history,now,selected)(m),optimized=create(snapshot.history,now,parameters)(m);
 if(!old.available||!plain.available||!optimized.available||!optimized.market){excluded.push({id:m.id,reason:'Insufficient archived features or eligible market'});continue;}
 test.push({id:m.id,date:day(m),league:m.league,commit:row.commit,predictionCutoff:snapshot.committedAt,quoteObservedAt:m.oddsObservedAt,odds:m.odds,provider:m.oddsProvider,leadMinutes:row.leadMinutes,actual:row.actual,y:row.actual[0]>row.actual[1]?0:row.actual[0]===row.actual[1]?1:2,baseline:old.rawProbabilities,uncalibrated:plain.rawProbabilities,candidate:optimized.rawProbabilities,market:norm(m.odds.map(v=>1/v))});
}
const rowsFor=key=>test.map(r=>({...r,p:r[key]})),heldout=Object.fromEntries(['baseline','uncalibrated','candidate','market'].map(k=>[k,metrics(rowsFor(k))]));
const uncertainty=pairedBootstrap(rowsFor('baseline'),rowsFor('candidate')),b=heldout.baseline,c=heldout.candidate,ci=uncertainty?.intervals;
const gateChecks={sampleSize:test.length>=200,distinctDates:(uncertainty?.dates||0)>=20,accuracyImproves:!!c&&c.accuracy>b.accuracy,logLossImproves:!!c&&c.logLoss<b.logLoss,brierImproves:!!c&&c.brier<b.brier,eceImproves:!!c&&c.ece<b.ece,accuracyIntervalPositive:!!ci&&ci.accuracy[0]>0,logLossIntervalNegative:!!ci&&ci.logLoss[1]<0,notWorseThanMarket:!!c&&c.logLoss<=heldout.market.logLoss};
const trainingHashes={history:sha(historyText),openingOdds:sha(oddsText)},engineSHA256=sha(read('site/predictions.js')),modelId='outcome-v4-'+sha(JSON.stringify({parameters,trainingHashes,engineSHA256})).slice(0,12);
const report={version:'outcome-v4',primaryTask:'home/draw/away',modelId,productionStatus:'retained-v2',parameters,referenceParameters:baseline,trainingHashes,replaySHA256:sha(replayText),protocolSHA256:sha(read('research/outcome-v4-protocol.md')),asOf:replay.settlementObservedAt,
 development:{n:candidates[0].metrics.n,candidates:candidates.length,selected:candidates[0],leaderboard:candidates.slice(0,5)},calibration:{n:calFeatures.length,candidates:calibrators.length,minimumImprovement:.005,before,best:calibrators[0],applied:calibrationApplied,selected:metrics(transform(calFeatures,parameters))},
 replay:{eligibleCompleted:replay.eligibleCompleted,archivedInputs:replay.rows.length,predicted:test.length,excluded:[...replay.excluded,...excluded],snapshots:Object.keys(replay.snapshots).length,dates:uncertainty?.dates||0,providers:[...new Set(test.map(r=>r.provider))],leadMinutes:test.length?{min:Math.min(...test.map(r=>r.leadMinutes)),max:Math.max(...test.map(r=>r.leadMinutes)),mean:test.reduce((s,r)=>s+r.leadMinutes,0)/test.length}:null,heldout,uncertainty},
 promotion:{passed:Object.values(gateChecks).every(Boolean),requirements:{minimumMatches:200,minimumDates:20},checks:gateChecks},
 limitations:['Historical training opening quotes are source-labelled ESPN BET fields without independently verified quote times.','Test prices and features are reconstructed from pregame Git commits, but candidate predictions were computed after games finished; this is retrospective replay, not prospective publishing.','Training is historical English Premier League; replay covers five leagues with DraftKings quotes, a provider and league distribution shift.','Only a few match dates: bootstrap intervals are descriptive and cannot establish cross-season stability.','Probabilities are not Chinese Sporttery fixed bonuses; no official odds equivalence or profitability claim.']};
const config={version:modelId,status:'shadow',primaryTask:'home/draw/away',parameters,baselineParameters:baseline,trainingHashes,engineSHA256,prospectiveWindow:{minLeadMinutes:15,maxLeadMinutes:120,maxQuoteAgeMinutes:30},promotionAutomatic:false};
const verify=process.argv.includes('--verify');function save(p,s){if(verify){if(read(p)!==s)throw Error('Frozen artifact mismatch: '+p);}else fs.writeFileSync(path.join(root,p),s);}
save('site/reports/outcome-v4.json',JSON.stringify(report,null,2)+'\n');
save('site/outcome-report.js','window.MATCHDAY_OUTCOME_RESEARCH = '+JSON.stringify(report)+';\n');
save('research/outcome-v4-test-predictions.json',JSON.stringify({modelId,parameters,rows:test},null,2)+'\n');
save('research/outcome-shadow-model.json',JSON.stringify(config,null,2)+'\n');
console.log(JSON.stringify({verified:verify,modelId,parameters,calibrationApplied,n:test.length,metrics:Object.fromEntries(Object.entries(heldout).map(([k,v])=>[k,v&&{n:v.n,accuracy:v.accuracy,logLoss:v.logLoss,brier:v.brier,ece:v.ece,classECE:v.classECE,drawRecall:v.byClass[1].recall}])),promotion:report.promotion,uncertainty},null,2));
