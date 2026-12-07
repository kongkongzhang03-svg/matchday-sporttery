'use strict';
(() => {
 const pct=v=>Number.isFinite(v)?(v*100).toFixed(2)+'%':'—';
 const table=(entries)=>`<div class="table-wrap" tabindex="0" role="region" aria-label="胜平负模型对照，窄屏可横向滚动"><table><thead><tr><th>方案</th><th>胜平负命中 ↑</th><th>对数损失 ↓</th><th>Brier ↓</th><th>校准误差 ECE ↓</th></tr></thead><tbody>${entries.map(([label,m])=>`<tr><td>${label}</td><td>${m?`${m.correct}/${m.n} · ${pct(m.accuracy)}`:'暂无已评分比赛'}</td><td>${m?.logLoss.toFixed(4)??'—'}</td><td>${m?.brier.toFixed(4)??'—'}</td><td>${pct(m?.ece)}</td></tr>`).join('')}</tbody></table></div>`;
 function monitorHTML(){
  const m=window.MATCHDAY_OUTCOME_MONITOR;
  if(!m)return '<p class="meta">'+(window.MATCHDAY_MONITOR_ERROR?'暂时无法读取赛前留档状态；不显示未经确认的命中率。':'正在读取赛前留档状态…')+'</p>';
  return `<p>已留档 <strong>${m.total}</strong> 场 · 待评分 ${m.pending} 场 · 已评分 ${m.settled} 场 · 排除 ${m.excluded.length} 场</p>${m.settled?table([['线上 v2',m.metrics.baseline],['实验候选',m.metrics.candidate],['赔率归一化',m.metrics.market]]):'<p class="meta">尚无已评分的提前发布预测，暂不显示命中率。</p>'}<p class="prediction-foot">每场在开赛前 15–120 分钟内保存一次新鲜赔率与预测，赛后不改写预测。只有确认已在开赛前提交的记录才评分；延期、赛程变更或赛果更正单独标记。此处与历史回放分开统计。最近更新：${esc(timeText(m.updatedAt))}（北京时间）。</p>`;
 }
 window.renderOutcomeResearch=()=>{
  const r=window.MATCHDAY_OUTCOME_RESEARCH;if(!r)return '';
  const h=r.replay.heldout,c=h.candidate,draw=c?.byClass[1],interval=r.replay.uncertainty?.intervals;
  return `<div class="outcome-research"><h3>最新验证 · 胜平负与赛前赔率</h3><p><strong>未发现可靠改善，线上继续使用 v2。</strong></p><p class="meta">${r.replay.eligibleCompleted} 场已完赛比赛中，${r.replay.predicted} 场具有可用的赛前输入；覆盖 ${r.replay.dates} 个 UTC 比赛日。赔率与战绩从开赛前的存档还原，候选预测在赛后计算，属于历史回放。</p><p class="prediction-foot">本次胜平负命中率：线上模型 ${pct(h.baseline?.accuracy)}，候选 ${pct(c?.accuracy)}。表格可横向滑动查看全部指标。</p>${table([['线上 v2',h.baseline],['候选（未上线）',c],['赔率基线',h.market]])}<details><summary>查看校准效果、平局识别与验证依据</summary><p class="prediction-foot">历史开发集 ${r.development.n} 场选择胜平负权重，另用 ${r.calibration.n} 场校准。选中赔率权重 ${pct(r.parameters.marketWeight)}、温度 ${r.parameters.temperature}、平局修正 ${r.parameters.drawBias}。该候选的胜平负概率完全来自校准后的赔率；战绩统计权重为 0。历史训练报价为 ESPN BET 开盘字段，缺少独立报价时间；本次回放则使用 ${esc(r.replay.providers.join(' / '))} 的实际赛前采集记录，来源和联赛范围存在差异。</p><p class="prediction-foot">本次 ${draw?.support??0} 场实际平局；候选将平局列为首选 ${draw?.predicted??0} 场，平局召回率 ${pct(draw?.recall)}。胜平负命中率没有改善，校准误差增加，不能用历史校准集上的改善替代新样本验证。</p><p class="prediction-foot">按比赛日期重采样的 95% 区间：命中率差 ${interval?.accuracy.map(pct).join(' 至 ')??'—'}；对数损失差 ${interval?.logLoss.map(v=>v.toFixed(4)).join(' 至 ')??'—'}。仅 ${r.replay.dates} 个比赛日，区间仅供描述，无法确认长期稳定性。预设上线门槛包括至少 ${r.promotion.requirements.minimumMatches} 场、${r.promotion.requirements.minimumDates} 个比赛日、命中率与概率指标改善及区间检验；比分不作为上线门槛。</p><p class="prediction-foot">赛前输入来自 ${r.replay.snapshots} 份 Git 存档，保留比赛、主客队、开赛时间和赔率来源的对应关系；排除 ${r.replay.excluded.length} 场不符合条件的比赛。实际提前量约 ${Math.floor(r.replay.leadMinutes?.min??0)}–${Math.ceil(r.replay.leadMinutes?.max??0)} 分钟。该时间是本站观察到报价的时间，不是提供方发布价格的时间，也不代表中国竞彩网官方固定奖金。</p><p class="prediction-foot"><a href="reports/outcome-v4.json" target="_blank" rel="noopener">完整胜平负报告</a> · <a href="https://github.com/kongkongzhang03-svg/matchday-sporttery/blob/main/research/outcome-v4-README.md" target="_blank" rel="noopener">冻结方案、逐场预测与赛前输入</a>。回放数据截至 ${esc(timeText(r.asOf))}（北京时间）。</p></details><details><summary>持续验证：先保存预测，再看赛果（实验）</summary><div id="outcomeMonitor">${monitorHTML()}</div><p class="prediction-foot">候选只作对照，不改变比赛卡片上的预测，也不会自动切换线上模型。每 10 分钟计划任务尝试记录，GitHub 调度延迟可能错过采样窗口。</p></details></div>`;
 };
 async function refreshMonitor(){
  if(document.hidden)return;
  try{
   const response=await fetch((window.MATCHDAY_CONFIG?.dataBase||'./data/')+'outcome-monitor.json?snapshot='+Math.floor(Date.now()/60000),{cache:'no-store'});
   if(!response.ok)throw Error('Unavailable');const value=await response.json();
   if(value.status!=='shadow'||value.modelId!==window.MATCHDAY_OUTCOME_RESEARCH?.modelId||!['total','pending','settled'].every(k=>Number.isSafeInteger(value[k])&&value[k]>=0)||!Array.isArray(value.excluded))throw Error('Invalid monitoring report');
   window.MATCHDAY_OUTCOME_MONITOR=value;window.MATCHDAY_MONITOR_ERROR=false;
  }catch{window.MATCHDAY_MONITOR_ERROR=true;}
  const target=document.querySelector('#outcomeMonitor');if(target)target.innerHTML=monitorHTML();
 }
 document.addEventListener('DOMContentLoaded',()=>{refreshMonitor();setInterval(refreshMonitor,60000);});
 document.addEventListener('visibilitychange',refreshMonitor);
})();
