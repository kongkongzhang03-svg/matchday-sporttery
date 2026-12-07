'use strict';
const best=p=>p.indexOf(Math.max(...p));
function metrics(rows){
 if(!rows.length)return null;
 const bins=()=>Array.from({length:5},(_,i)=>({lower:i/5,upper:(i+1)/5,n:0,confidence:0,hits:0}));
 const top=bins(),classes=[bins(),bins(),bins()],confusion=Array.from({length:3},()=>[0,0,0]);
 let correct=0,logLoss=0,brier=0;
 for(const r of rows){
  if(![0,1,2].includes(r.y)||r.p.length!==3||r.p.some(p=>!Number.isFinite(p)||p<0||p>1)||Math.abs(r.p.reduce((s,v)=>s+v,0)-1)>1e-10)throw Error('Invalid probability row');
  const pred=best(r.p),hit=+(pred===r.y),confidence=r.p[pred];correct+=hit;confusion[r.y][pred]++;
  logLoss-=Math.log(Math.max(1e-15,r.p[r.y]));brier+=r.p.reduce((s,v,i)=>s+(v-+(r.y===i))**2,0);
  const b=top[Math.min(4,Math.floor(confidence*5))];b.n++;b.confidence+=confidence;b.hits+=hit;
  r.p.forEach((v,i)=>{const c=classes[i][Math.min(4,Math.floor(v*5))];c.n++;c.confidence+=v;c.hits+=+(r.y===i);});
 }
 const rel=bs=>bs.filter(b=>b.n).map(b=>({...b,confidence:b.confidence/b.n,frequency:b.hits/b.n}));
 const ece=bs=>bs.reduce((s,b)=>s+b.n/rows.length*Math.abs(b.confidence-b.frequency),0);
 const reliability=rel(top),classReliability=classes.map(rel),n=rows.length;
 const byClass=confusion.map((r,i)=>{const support=r.reduce((a,b)=>a+b,0),predicted=confusion.reduce((s,row)=>s+row[i],0);return {label:['home','draw','away'][i],support,predicted,correct:r[i],precision:predicted?r[i]/predicted:null,recall:support?r[i]/support:null,ece:ece(classReliability[i]),reliability:classReliability[i]};});
 return {n,correct,accuracy:correct/n,logLoss:logLoss/n,brier:brier/n,ece:ece(reliability),classECE:byClass.reduce((s,v)=>s+v.ece,0)/3,confusion,byClass,reliability};
}
function pairedBootstrap(reference,candidate){
 if(reference.length!==candidate.length||candidate.some((r,i)=>r.id!==reference[i].id))throw Error('Mismatched paired cohort');
 if(!candidate.length)return null;
 const groups=Object.values(Object.groupBy(candidate.map((r,i)=>({r,b:reference[i]})),x=>x.r.date));
 let seed=20261207;const rand=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
 const values={accuracy:[],logLoss:[],brier:[],ece:[]};
 for(let i=0;i<2000;i++){
  const sampled=Array.from({length:groups.length},()=>groups[Math.floor(rand()*groups.length)]).flat();
  const a=metrics(sampled.map(v=>v.b)),b=metrics(sampled.map(v=>v.r));for(const key of Object.keys(values))values[key].push(b[key]-a[key]);
 }
 return {unit:'UTC kickoff date',dates:groups.length,resamples:2000,seed:20261207,intervals:Object.fromEntries(Object.entries(values).map(([key,v])=>{v.sort((a,b)=>a-b);return [key,[v[50],v[1949]]];}))};
}
module.exports={metrics,pairedBootstrap,best};
