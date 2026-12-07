'use strict';
// Prospective shadow records. Production forecasts are never changed by this script.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {create}=require('../site/predictions.js');
const {metrics}=require('./outcome_metrics.cjs');
const hash=value=>crypto.createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const prices=a=>Array.isArray(a)&&a.length===3&&a.every(v=>Number.isFinite(v)&&v>1);
const score=a=>Array.isArray(a)&&a.length===2&&a.every(v=>Number.isInteger(v)&&v>=0);
const norm=a=>{const total=a.reduce((s,v)=>s+v,0);return a.map(v=>v/total);};
function evolve(dataset,health,ledger,config,now,sourceHash){
 if(ledger.modelId!==config.version)throw Error('Shadow model changed: start a separate ledger, never pool versions');
 const rows=structuredClone(ledger.records),ids=new Set(rows.map(r=>r.id)),at=new Date(now).toISOString();
 const observed=Date.parse(dataset.lastSuccessAt),healthy=health.status==='ok'&&health.feeds?.fixtures?.status==='ok'&&Number.isFinite(observed)&&observed<=now&&now-observed<=1800000;
 const baseline=create(dataset.matches,now,config.baselineParameters),candidate=create(dataset.matches,now,config.parameters);
 const {minLeadMinutes,maxLeadMinutes,maxQuoteAgeMinutes}=config.prospectiveWindow;
 for(const m of dataset.matches){
  if(ids.has(m.id)||!healthy||m.status!=='scheduled'||!m.inCurrentList||!prices(m.odds)||!m.oddsProvider)continue;
  const lead=(Date.parse(m.kickoff)-now)/60000,quote=Date.parse(m.oddsObservedAt);
  if(!(lead>=minLeadMinutes&&lead<=maxLeadMinutes&&quote<now&&now-quote<=maxQuoteAgeMinutes*60000))continue;
  const b=baseline(m),c=candidate(m);if(!b.available||!c.available||!c.market)continue;
  const forecast={id:m.id,league:m.league,home:m.home,away:m.away,kickoff:m.kickoff,recordedAt:at,quoteObservedAt:m.oddsObservedAt,provider:m.oddsProvider,odds:m.odds,modelId:config.version,modelSHA256:hash(config),sourceSHA256:sourceHash,sourceObservedAt:dataset.lastSuccessAt,leadMinutes:lead,baseline:b.rawProbabilities,candidate:c.rawProbabilities,market:norm(m.odds.map(v=>1/v))};
  rows.push({id:m.id,forecast,forecastSHA256:hash(forecast),status:'pending',committedBeforeResult:false});ids.add(m.id);
 }
 const matches=new Map(dataset.matches.map(m=>[m.id,m]));
 for(const r of rows){
  if(hash(r.forecast)!==r.forecastSHA256)throw Error('Immutable forecast checksum mismatch');
  const m=matches.get(r.id);if(!m)continue;
  if(m.home.id!==r.forecast.home.id||m.away.id!==r.forecast.away.id||Date.parse(m.kickoff)!==Date.parse(r.forecast.kickoff)){
   r.status='excluded';r.reason='Fixture identity or kickoff changed after forecast';continue;
  }
  if(['postponed','cancelled'].includes(m.status)){
   r.status='excluded';r.reason='Fixture postponed or cancelled after forecast';continue;
  }
  if(r.status==='excluded'||m.status!=='finished'||!score(m.score))continue;
  // Only score forecasts known to exist in an earlier successful repository commit.
  const published=Date.parse(r.publication?.committedAt);
  if(!r.committedBeforeResult||!Number.isFinite(published)||!Number.isFinite(observed)||observed>now||published<Date.parse(r.forecast.recordedAt)||published>=Date.parse(m.kickoff)||Date.parse(r.forecast.recordedAt)>=Date.parse(m.kickoff)||observed<=Date.parse(m.kickoff)||now<Date.parse(m.kickoff))continue;
  if(r.actual&&String(r.actual)!==String(m.score)){
   r.status='excluded';r.reason='Source result changed; manual review required';r.correctedScore=m.score;continue;
  }
  if(r.status==='pending'){
   r.status='settled';r.actual=m.score;r.settledAt=at;r.resultObservedAt=dataset.lastSuccessAt;
  }
 }
 return {...ledger,updatedAt:at,records:rows};
}
function reportFor(ledger,now){
 const rows=ledger.records.filter(r=>r.status==='settled');
 const metricsFor=key=>metrics(rows.map(r=>({id:r.id,date:new Date(r.forecast.kickoff).toISOString().slice(0,10),y:r.actual[0]>r.actual[1]?0:r.actual[0]===r.actual[1]?1:2,p:r.forecast[key]})));
 return {version:1,modelId:ledger.modelId,status:'shadow',updatedAt:new Date(now).toISOString(),windowMinutes:[15,120],total:ledger.records.length,pending:ledger.records.filter(r=>r.status==='pending').length,settled:rows.length,excluded:ledger.records.filter(r=>r.status==='excluded').map(r=>({id:r.id,reason:r.reason})),metrics:{baseline:metricsFor('baseline'),candidate:metricsFor('candidate'),market:metricsFor('market')},note:'Prospective records are separate from historical replay. No automatic model promotion.'};
}
function main(){
 const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
 const config=JSON.parse(read('research/outcome-shadow-model.json')),file='research/outcome-shadow-ledger.json';
 if(hash(read('site/predictions.js'))!==config.engineSHA256)throw Error('Prediction engine differs from frozen shadow model');
 const ledger=fs.existsSync(path.join(root,file))?JSON.parse(read(file)):{version:1,modelId:config.version,records:[]};
 // A record is established only if it exists in HEAD, not just in an uncommitted local file.
 let previous=[],publication=null;try{
  const exec=(args)=>require('node:child_process').execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:32*1024*1024,stdio:['pipe','pipe','pipe']});
  previous=JSON.parse(exec(['show','HEAD:'+file])).records;
  const [commit,committedAt]=exec(['log','-1','--format=%H %cI','HEAD','--',file]).trim().split(' ');publication={commit,committedAt};
 }catch{/* First publication. */}
 const committed=new Map(previous.map(r=>[r.id,r]));
 for(const row of ledger.records){
  const prior=committed.get(row.id),proof=prior?.publication||publication;
  const verified=!!prior&&prior.forecastSHA256===row.forecastSHA256&&Date.parse(proof?.committedAt)>=Date.parse(row.forecast.recordedAt)&&Date.parse(proof?.committedAt)<Date.parse(row.forecast.kickoff);
  row.committedBeforeResult=verified;if(verified)row.publication=proof;
 }
 const text=read('site/data/matches.json'),data=JSON.parse(text),health=JSON.parse(read('site/data/sync.json')),now=Date.now();
 const next=evolve(data,health,ledger,config,now,hash(text)),report=reportFor(next,now);
 for(const [file,value] of [['research/outcome-shadow-ledger.json',next],['site/data/outcome-monitor.json',report]]){
  const target=path.join(root,file),temp=target+'.tmp';fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n');fs.renameSync(temp,target);
 }
 console.log(JSON.stringify({modelId:config.version,total:report.total,pending:report.pending,settled:report.settled,excluded:report.excluded.length}));
}
if(require.main===module)main();
module.exports={evolve,reportFor,hash};
