'use strict';
// Shared browser/backtest engine. Parameters are selected on chronological development splits.
(() => {
  const outcome=(h,a)=>h>a?0:h===a?1:2;
  const normalize=a=>{const total=a.reduce((s,v)=>s+v,0);return a.map(v=>v/total);};
  const blendOutcomes=(statistical,market,{marketWeight=0,temperature=1,drawBias=0}={})=>{
    const mixed=market?statistical.map((v,i)=>(1-marketWeight)*v+marketWeight*market[i]):statistical;
    return normalize(mixed.map((v,i)=>Math.exp(Math.log(Math.max(v,1e-12))/temperature+(i===1?drawBias:0))));
  };
  const roundPercent=a=>{const p=a.map(v=>Math.round(v*1000)/10);p[p.indexOf(Math.max(...p))]+=100-p.reduce((s,v)=>s+v,0);return p.map(v=>Math.round(v*10)/10);};
  const poisson=lambda=>{const p=[Math.exp(-lambda)];for(let i=1;i<=15;i++)p.push(p[i-1]*lambda/i);return p;};
  function create(matches,now=Date.now(),options={}) {
    const cfg={recent:5,shrink:3,h2hWeight:.1,marketWeight:.4,temperature:1,drawBias:0,goalScale:1,rho:0,scoreTemperature:1,scoreMode:'outcome',...options};
    const history=matches.filter(m=>m.status==='finished'&&Array.isArray(m.score)&&m.score.length===2&&m.score.every(v=>Number.isInteger(v)&&v>=0)).sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff));
    const cache=new Map();
    return m=>{
      if(cache.has(m.id))return cache.get(m.id);
      const historical=Date.parse(m.kickoff)<=now;
      const cutoff=Math.min(now,Date.parse(m.kickoff));
      // Three-hour buffer avoids using games that were still playing at the cutoff.
      const past=history.filter(v=>v.id!==m.id&&v.league===m.league&&Date.parse(v.kickoff)+10800000<cutoff);
      const same=(a,b)=>a.id&&b.id?a.id===b.id:a.name===b.name;
      const form=team=>{
        const rows=past.filter(v=>same(v.home,team)||same(v.away,team)).slice(0,cfg.recent);
        const f={n:rows.length,w:0,d:0,l:0,gf:0,ga:0};
        rows.forEach(v=>{const i=same(v.home,team)?0:1;const gf=v.score[i],ga=v.score[1-i];f.gf+=gf;f.ga+=ga;f[gf>ga?'w':gf===ga?'d':'l']++;});return f;
      };
      const h=form(m.home),a=form(m.away);
      const h2h=past.filter(v=>(same(v.home,m.home)&&same(v.away,m.away))||(same(v.away,m.home)&&same(v.home,m.away))).slice(0,3);
      const reasons=[`${m.home.name}近 ${h.n} 场：${h.w}胜${h.d}平${h.l}负，进 ${h.gf} 球、失 ${h.ga} 球。`,`${m.away.name}近 ${a.n} 场：${a.w}胜${a.d}平${a.l}负，进 ${a.gf} 球、失 ${a.ga} 球。`];
      const quoteAt=Date.parse(m.oddsObservedAt||m.listObservedAt);
      const quoteBefore=Number.isFinite(quoteAt)&&quoteAt<cutoff&&quoteAt<=now;
      const quoteFresh=historical?quoteBefore:quoteBefore&&now-quoteAt<=1800000;
      const market=quoteFresh&&Array.isArray(m.odds)&&m.odds.length===3&&m.odds.every(p=>Number.isFinite(p)&&p>1)?normalize(m.odds.map(v=>1/v)):null;
      reasons.push(h2h.length?`采集范围内有 ${h2h.length} 场此前交锋，主客场方向已校正；对预期进球的权重为 ${(100*cfg.h2hWeight*h2h.length/3).toFixed(1)}%。`:'采集范围内暂无此前交锋，交锋权重为 0。');
      reasons.push(market?`${m.oddsProvider||'来源'} 胜平负赔率 ${m.odds.map(v=>v.toFixed(2)).join(' / ')}，去除总和溢价后的参考权重为 ${roundPercent(market).join('% / ')}%。`:'没有可用的赛前赔率快照（可能缺失、过期或采集晚于开赛），未纳入赔率权重。');
      const base={historical,reasons,homeForm:h,awayForm:a,h2hCount:h2h.length,market:market?roundPercent(market):null,generatedAt:new Date(now).toISOString()};
      if(['cancelled','postponed'].includes(m.status)||h.n<3||a.n<3||past.length<20){
        const result={...base,available:false,reason:['cancelled','postponed'].includes(m.status)?'比赛取消或延期，暂停预测。':'样本不足：双方至少各需 3 场此前赛果、联赛至少 20 场，暂不生成比分。'};cache.set(m.id,result);return result;
      }
      const homeAvg=past.reduce((s,v)=>s+v.score[0],0)/past.length,awayAvg=past.reduce((s,v)=>s+v.score[1],0)/past.length,avg=(homeAvg+awayAvg)/2;
      const rate=(sum,n)=>(sum+cfg.shrink*avg)/(n+cfg.shrink);
      let lh=(rate(h.gf,h.n)+rate(a.ga,a.n))/2*homeAvg/(avg||1),la=(rate(a.gf,a.n)+rate(h.ga,h.n))/2*awayAvg/(avg||1);
      if(h2h.length){const w=cfg.h2hWeight*h2h.length/3;const gf=h2h.reduce((s,v)=>s+v.score[same(v.home,m.home)?0:1],0)/h2h.length,ga=h2h.reduce((s,v)=>s+v.score[same(v.home,m.home)?1:0],0)/h2h.length;lh=(1-w)*lh+w*gf;la=(1-w)*la+w*ga;}
      lh=Math.min(4.5,Math.max(.2,lh*cfg.goalScale));la=Math.min(4.5,Math.max(.2,la*cfg.goalScale));
      const hp=poisson(lh),ap=poisson(la),grid=[],raw=[0,0,0];
      hp.forEach((ph,i)=>ap.forEach((pa,j)=>{const correction=i===0&&j===0?1-lh*la*cfg.rho:i===0&&j===1?1+lh*cfg.rho:i===1&&j===0?1+la*cfg.rho:i===1&&j===1?1-cfg.rho:1;const p=Math.pow(ph*pa*Math.max(.001,correction),1/cfg.scoreTemperature),o=outcome(i,j);grid.push({home:i,away:j,p,outcome:o});raw[o]+=p;}));
      const statistical=normalize(raw),blend=blendOutcomes(statistical,market,cfg);
      grid.forEach(v=>v.p=v.p/raw[v.outcome]*blend[v.outcome]);grid.sort((x,y)=>y.p-x.p);
      const best=blend.indexOf(Math.max(...blend));
      const result={...base,available:true,rawProbabilities:blend,probabilities:roundPercent(blend),best,score:cfg.scoreMode==='modal'?grid[0]:grid.find(v=>v.outcome===best),alternatives:grid.slice(0,3),expectedGoals:[lh,la],sample:past.length};
      if(cfg.includeGrid)result.grid=grid;
      if(cfg.includeStatistical)result.statisticalProbabilities=statistical;
      if(cfg.scoreMode==='modal')reasons.push(`比分取整个分布中概率最高的一项，可能与汇总的胜平负倾向不同；进球缩放 ${cfg.goalScale.toFixed(2)}，低比分相关修正 ${cfg.rho.toFixed(2)}，比分温度 ${cfg.scoreTemperature.toFixed(2)}。`);
      reasons.push(`以此前 ${past.length} 场联赛估计主客场基准；近期进失球向联赛均值收缩，预期进球约 ${lh.toFixed(2)} : ${la.toFixed(2)}。${cfg.marketWeight>0&&market?`统计模型 ${(1-cfg.marketWeight)*100}% + 赔率参考 ${cfg.marketWeight*100}%。`:'统计模型权重 100%；赔率仅作对照（历史赔率融合尚未验证出可靠改善）。'} 概率校准温度 ${cfg.temperature.toFixed(2)}，平局修正 ${cfg.drawBias.toFixed(2)}。`);
      cache.set(m.id,result);return result;
    };
  }
  const api={create,blendOutcomes};if(typeof module!=='undefined'&&module.exports)module.exports=api;else window.MATCHDAY_PREDICTIONS=api;
})();
