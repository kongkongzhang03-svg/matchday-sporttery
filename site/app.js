'use strict';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const labels = ['主胜', '平局', '客胜'];
const fmt = n => Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const timeText = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai', hour12:false}) : '尚无成功记录';
const matchNames = m => `${m.home.name} vs ${m.away.name}`;
let forecast = window.MATCHDAY_PREDICTIONS.create([]);
const STORAGE = 'matchday-sporttery-v1';
let data = {matches:[]}, health = {feeds:{}}, view = 'overview', selected = null, selectedBet = null, loading = false, toastTimer, visibleLimit = 60;
let account = {balance:1000, favorites:[], records:[]};
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE));
  if (saved && Number.isFinite(saved.balance) && saved.balance >= 0 && Array.isArray(saved.favorites) && saved.favorites.every(x=>typeof x==='string') && Array.isArray(saved.records) && saved.records.every(r=>typeof r.matchId==='string' && [0,1,2].includes(r.outcome) && Number.isSafeInteger(r.stake) && r.stake>=10 && Number.isFinite(r.odds) && r.odds>1 && ['pending','won','lost','refunded'].includes(r.status))) account=saved;
} catch { /* No storage: session-only mode, reported when saving. */ }
function save() { try {localStorage.setItem(STORAGE,JSON.stringify(account)); return true;} catch {return false;} }
function toast(message) { $('#toast').textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').textContent='',5000); }
function fresh(at) {const age=Date.now()-Date.parse(at);return Number.isFinite(age)&&age>=-60000&&age<=30*60*1000;}
function isUpcoming(m) {return m.status==='scheduled'&&Date.parse(m.kickoff)>Date.now();}
function offered(m) {return isUpcoming(m)&&m.inCurrentList&&Array.isArray(m.odds)&&m.odds.length===3&&m.odds.every(v=>Number.isFinite(v)&&v>1);}
function canPredict(m) {return isUpcoming(m)&&m.inCurrentList&&Array.isArray(m.odds)&&m.odds.length===3&&m.odds.every(x=>Number.isFinite(x)&&x>1)&&fresh(m.oddsObservedAt||m.listObservedAt)&&fresh(m.listObservedAt)&&health.feeds?.fixtures?.status==='ok'&&fresh(health.feeds.fixtures.lastSuccessAt);}
function statusText(m) {return m.status==='finished'?'已确认赛果':m.status==='cancelled'?'比赛取消':m.status==='postponed'?'比赛延期':m.status==='live'?'进行中 · '+esc(m.displayClock||'来源未提供时间'):isUpcoming(m)?'未到开赛时间':'状态待来源确认';}
function badge(team,index=0) {return `<span class="crest" style="--team:${index?'#416ca9':'#6c8640'}" aria-hidden="true">${esc(team.name.slice(0,2))}</span>`;}
function filtered() {
  const date=$('#dateFilter').value, league=$('#leagueFilter').value, query=$('#search').value.trim().toLowerCase();
  const priority=m=>m.status==='live'?2:isUpcoming(m)?1:0;
  return data.matches.filter(m=>offered(m)&&(!date||m.kickoff.slice(0,10)===date)&&(!league||m.league===league)&&(!query||[matchNames(m),m.home.nameOriginal,m.away.nameOriginal,m.home.searchAliases,m.away.searchAliases,m.number,m.league].join(' ').toLowerCase().includes(query))&&(view!=='favorites'||account.favorites.includes(m.id))).sort((a,b)=>priority(b)-priority(a)||(isUpcoming(a)?Date.parse(a.kickoff)-Date.parse(b.kickoff):Date.parse(b.kickoff)-Date.parse(a.kickoff)));
}
function renderHealth() {
  const banner=$('#sourceBanner'), feeds=health.feeds||{}, complete=health.status==='ok', latest=feeds.fixtures?.lastSuccessAt;
  const stale=!fresh(latest), missing=!data.matches.length;
  banner.className='source-banner '+(!complete||stale?(missing?'error':'warning'):'');
  const message=health.status==='loading'?'正在读取已发布的数据快照…':health.status==='load-error'?(missing?'暂时无法读取网站数据文件，请稍后刷新。':'本次读取失败，继续展示上次成功读取的比赛和赔率。'):health.status==='pending'?'等待首次抓取成功；当前没有真实赛事数据。':!complete?(missing?'ESPN 接口抓取失败，尚未取得真实赛事数据。':'ESPN 数据同步未全部成功，保留上次成功快照。'):stale?'更新延迟：数据已超过 30 分钟未更新。比赛、赔率和模型分析仍可查看，仅暂停新增积分预测。':'正在展示 ESPN 最近一次成功采集的数据。';
  const delayed=health.lastAttemptAt && Date.now()-Date.parse(health.lastAttemptAt)>20*60*1000;
  banner.innerHTML=`${esc(message)}<small>最近尝试抓取：${esc(health.lastAttemptAt?timeText(health.lastAttemptAt):'暂无记录')}${delayed?' · 已超过计划间隔，请查看任务运行记录':''}<br>赛程检查成功：${esc(timeText(latest))} · 历史缓存最早校验：${esc(timeText(feeds.results?.lastSuccessAt))}（北京时间）<br>计划每 10 分钟采集；本页每分钟检查新快照。任务可能延迟。${Object.values(feeds).filter(f=>f.status==='error').map(f=>' '+esc(f.error)).join('')} <a href="https://github.com/kongkongzhang03-svg/matchday-sporttery/actions/workflows/sync-data.yml" target="_blank" rel="noopener noreferrer">查看任务运行记录</a></small>`;
  $('#topStatus').textContent=health.status==='loading'?'读取中':missing?'等待真实数据':!complete?'读取异常 · 保留快照':stale?'更新延迟 · 保留快照':'ESPN 数据快照';
}
function renderMetrics() {
  const available=data.matches.filter(offered);
  $('#metricTotal').textContent=String(available.length).padStart(2,'0');$('#metricFinished').textContent=String(available.filter(canPredict).length).padStart(2,'0');$('#metricUpcoming').textContent=String(new Set(available.flatMap(m=>[m.home.id,m.away.id])).size).padStart(2,'0');$('#leagueCount').textContent=`${new Set(available.map(m=>m.league)).size} 个联赛`;
  $('#predictionAvailability').textContent=available.length&&!available.some(canPredict)?'新鲜度不足，仍可查看比赛':'赔率与数据有效';
  $('#allCount').textContent=available.length;$('#balance').textContent=fmt(account.balance);$('#favCount').textContent=available.filter(m=>account.favorites.includes(m.id)).length;$('#metricPredictions').textContent=String(account.records.length).padStart(2,'0');$('#metricPending').textContent=`${account.records.filter(r=>r.status==='pending').length} 条待结算`;
}
function forecastCard(m) {
  const f=forecast(m),tag=f.historical?'历史回算':'预测';
  return `<div class="odds-update">${f.available?`${tag}：${labels[f.best]} · 模型 ${f.probabilities[f.best]}%<br>${labels.map((label,i)=>`${label} ${f.probabilities[i]}%`).join(' · ')}<br><small>比分参考 ${f.score.home}:${f.score.away}</small>`:`${tag}：${esc(f.reason)}`}</div>`;
}
function renderFixtures() {
  const all=filtered(), list=all.slice(0,view==='overview'?6:visibleLimit);
  $('#fixtureCount').textContent=`${list.length} / ${all.length} 场`;
  if (!list.some(m=>m.id===selected)) selected=list[0]?.id??null;
  $('#detailSection').hidden=!selected||view==='records';
  if(!list.length) {
    const available=data.matches.filter(offered).length;
    const title=!data.matches.length?'等待真实数据连接':available?(view==='favorites'?'当前没有符合条件的已关注比赛':'没有符合筛选条件的比赛'):'暂无已开赔率的赛前比赛';
    const explanation=!data.matches.length?'暂未读取到真实赛程，请查看上方的数据连接状态。':available?`当前快照仍有 ${available} 场带赔率的赛前比赛；日期、联赛、搜索或关注条件限制了显示范围。`:'当前采集范围内暂无符合条件的比赛。比赛开赛后会从赛前列表移除，历史数据仍保留用于分析和评分。';
    $('#fixtures').innerHTML=`<div class="empty no-data-splash"><h2>${title}</h2><p>${explanation}</p>${available?'<button class="primary" data-reset-filters="true">清除筛选，查看全部赔率赛事</button>':'<p class="meta">仅展示未开赛且有完整胜平负赔率的真实比赛；本页会自动检查下一份快照。</p>'}${!data.matches.length?'<a class="text-button" href="demo.html">查看独立演示版</a>':''}</div>`;return;
  }
  $('#fixtures').innerHTML=list.map(m=>`<article class="fixture ${m.id===selected?'selected':''}"><div class="fixture-top"><span>${esc(m.league)} · ${esc(m.number)}</span><button class="favorite ${account.favorites.includes(m.id)?'on':''}" data-favorite="${esc(m.id)}" aria-label="${account.favorites.includes(m.id)?'取消关注':'关注'}${esc(matchNames(m))}" aria-pressed="${account.favorites.includes(m.id)}">${icon('star')}</button></div><small>${esc(timeText(m.kickoff))} · ${statusText(m)}</small><button class="match-select" data-select="${esc(m.id)}" aria-pressed="${m.id===selected}" aria-label="查看${esc(matchNames(m))}详情"><span class="team-row">${badge(m.home)}<span>${esc(m.home.name)}</span><b>${m.score?.[0]??'—'}</b></span><span class="team-row">${badge(m.away,1)}<span>${esc(m.away.name)}</span><b>${m.score?.[1]??'—'}</b></span></button><div class="odds">${labels.map((l,i)=>`<button class="odd" data-bet="${esc(m.id)},${i}" ${canPredict(m)?'':'disabled'} aria-label="${esc(matchNames(m))}${l}积分预测"><span>${l}</span><b>${m.odds?.[i]?.toFixed(2)??'—'}</b></button>`).join('')}</div><div class="odds-update">${canPredict(m)?'胜平负赔率 · 可保存本地积分预测':'赔率仅供查询 · 当前不可提交预测'}</div>${forecastCard(m)}</article>`).join('');
  if(view!=='overview'&&list.length<all.length)$('#fixtures').insertAdjacentHTML('beforeend','<button class="load-button" style="grid-column:1/-1" data-more="true">再显示 60 场</button>');
}
function renderDetail() {
  const m=data.matches.find(m=>m.id===selected);if(!m)return;
  $('#scoreboard').innerHTML=`<div class="scoreboard"><p class="match-caption">${esc(m.league)} · ${esc(m.number)} · ${esc(timeText(m.kickoff))}</p><div class="scoreline"><div class="hero-team">${badge(m.home)}<strong>${esc(m.home.name)}</strong><small>主队</small></div><div><div class="score">${m.score?.[0]??'—'} <span>:</span> ${m.score?.[1]??'—'}</div><div class="score-time">${statusText(m)}</div></div><div class="hero-team">${badge(m.away,1)}<strong>${esc(m.away.name)}</strong><small>客队</small></div></div><div class="pitch"><div class="center-circle"></div><div class="goal-area left"></div><div class="goal-area right"></div><div class="pitch-event"><strong>${m.status==='finished'?'常规时间赛果已发布':m.status==='live'?'比赛进行中 · 定时快照':'等待比赛开始'}</strong><small>比分与进度来自 ESPN · 不提供逐秒推送</small></div></div></div>`;
  $('#stats').innerHTML=`<div class="stat-head"><span>${esc(m.home.name)}</span><span>ESPN 统计快照</span><span>${esc(m.away.name)}</span></div>`+[['possession','控球率'],['shots','射门'],['shotsOnTarget','射正'],['corners','角球']].map(([key,label])=>{
    const values=m.statistics?.[key],valid=Array.isArray(values)&&values.length===2&&values.every(n=>Number.isFinite(n)&&n>=0),total=valid?values[0]+values[1]:0;
    const left=total?values[0]/total*100:50,suffix=key==='possession'?'%':'';
    return `<div class="stat"><div class="stat-values"><b>${valid?fmt(values[0])+suffix:'—'}</b><span>${label}${valid?'':' · 暂无数据'}</span><b>${valid?fmt(values[1])+suffix:'—'}</b></div><div class="dualbar" aria-hidden="true"><i style="width:${left}%;opacity:${valid?1:.15}"></i><i style="width:${100-left}%;opacity:${valid?1:.15}"></i></div></div>`;
  }).join('')+`<p class="meta">快照采集：${esc(timeText(m.observedAt||m.listObservedAt))} · ${/^espn:\d+$/.test(m.id)?`<a href="https://www.espn.com/soccer/match/_/gameId/${m.id.slice(5)}" target="_blank" rel="noopener noreferrer">查看 ESPN 比赛原页</a>`:'来源未提供比赛链接'}</p>`;
  const f=forecast(m);
  const heading=f.historical?'历史回算 · 非赛前发布':'赛前预测 · 模型参考';
  const reasons=f.reasons.map(reason=>`<div class="reason">${icon('chart')}<div>${esc(reason)}</div></div>`).join('');
  if(!f.available)$('#prediction').innerHTML=`<div class="forecast-empty">${esc(f.reason)}</div><div class="reason-list">${reasons}</div><p class="prediction-foot">${heading} · 数据不足时不补造预测。</p>`;
  else {
    const p=f.probabilities;
    $('#prediction').innerHTML=`<div class="prediction-hero"><div><small>${heading}</small><strong>倾向${labels[f.best]}</strong><small>主胜、平局、客胜概率为主要判断依据</small></div><div class="confidence" style="--progress:${p[f.best]}%"><b>${p[f.best]}<span style="font-size:12px">%</span></b><small>模型估计</small></div></div><div class="probability" aria-hidden="true">${p.map(v=>`<i style="width:${v}%"></i>`).join('')}</div><div class="prob-labels">${p.map((v,i)=>`<span>${labels[i]}<b>${v}%</b></span>`).join('')}</div><details class="auxiliary-score"><summary>辅助参考比分 ${f.score.home} : ${f.score.away}</summary><p class="prediction-foot">比分为主队 : 客队。倾向对应比分的模型概率 ${(f.score.p*100).toFixed(1)}%。概率最高的三个比分：${f.alternatives.map(v=>`${v.home}:${v.away}（${(v.p*100).toFixed(1)}%）`).join('、')}。比分仅作辅助，不作为主要判断依据。</p></details><div class="reason-list">${reasons}</div><details><summary>方法与局限</summary><p class="prediction-foot">简化独立泊松进球模型，参数由按时间划分的开发集选择。当前使用近 12 场，交锋与赔率权重为 0。校准集比较后保留原概率，不表示概率已充分校准。仅使用目标比赛之前、且已结束的联赛记录。不包含伤停、首发或杯赛。历史回算使用现有赛果档案，不代表当时发布过预测。比分和概率均不保证命中。</p></details><p class="prediction-foot">计算时间：${esc(timeText(f.generatedAt))}（北京时间）。来源：ESPN；赔率 ${esc(m.oddsProvider||'暂无')}。</p>`;
  }
  renderChart(m);renderHistory(m);
}
function renderChart(m) {
  const points=(m.oddsHistory||[]).filter(p=>p.odds?.length===3);
  if(points.length<2){$('#oddsChart').innerHTML=`<div class="history-empty">${points.length?'已采集 1 个快照，至少 2 个快照后显示走势。':'尚无已采集赔率快照。'}</div><p class="meta">仅绘制实际抓取的历史值，不补造开盘前走势。</p>`;return;}
  const shown=points.length>24?Array.from({length:24},(_,i)=>points[Math.round(i*(points.length-1)/23)]):points;
  const low=Math.max(1,Math.floor(Math.min(...shown.flatMap(p=>p.odds))-.1)),high=Math.ceil(Math.max(...shown.flatMap(p=>p.odds))+.1), x=i=>40+i*390/(shown.length-1),y=v=>140-(v-low)/(high-low||1)*115;
  const colors=['var(--accent)','#a0aec0','var(--blue)'];let chart='<svg class="chart" viewBox="0 0 460 180" role="img" aria-label="已采集胜平负赔率走势，详细数值见下方表格">';
  for(let i=0;i<4;i++){const n=low+(high-low)*i/3;chart+=`<line class="chart-grid" x1="40" x2="430" y1="${y(n)}" y2="${y(n)}"/><text x="2" y="${y(n)+4}">${n.toFixed(1)}</text>`;}
  colors.forEach((color,j)=>{chart+=`<polyline fill="none" stroke="${color}" stroke-width="2.5" ${j===1?'stroke-dasharray="5 5"':''} points="${shown.map((p,i)=>`${x(i)},${y(p.odds[j])}`).join(' ')}"/>`;shown.forEach((p,i)=>chart+=`<circle cx="${x(i)}" cy="${y(p.odds[j])}" r="3" fill="${color}"><title>${esc(timeText(p.at))} ${labels[j]} ${p.odds[j]}</title></circle>`);});
  [0,shown.length-1].forEach(i=>chart+=`<text x="${x(i)}" y="169" text-anchor="${i?'end':'start'}">${esc(new Date(shown[i].at).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'}))}</text>`);chart+='</svg>';
  $('#oddsChart').innerHTML=`<div class="chart-legend"><span><i class="legend-line"></i>主胜</span><span><i class="legend-line draw"></i>平局（虚线）</span><span><i class="legend-line away"></i>客胜</span></div>${chart}<p class="meta">${esc(timeText(points[0].at))} 至 ${esc(timeText(points.at(-1).at))} · 北京时间</p><details class="chart-data"><summary>查看全部 ${points.length} 个快照</summary><div class="table-wrap"><table><thead><tr><th>采集时间</th><th>主胜</th><th>平局</th><th>客胜</th></tr></thead><tbody>${points.map(p=>`<tr><td>${esc(timeText(p.at))}</td>${p.odds.map(v=>`<td>${v.toFixed(2)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}
function sameTeam(a,b){return a.id&&b.id?a.id===b.id:a.name===b.name;}
function renderHistory(m) {
  const previous=data.matches.filter(v=>v.status==='finished'&&v.score&&Date.parse(v.kickoff)<Date.parse(m.kickoff)).sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff));
  const teamForm=t=>previous.filter(v=>sameTeam(v.home,t)||sameTeam(v.away,t)).slice(0,5);
  const forms=[m.home,m.away].map(t=>{const records=teamForm(t);return `<div class="form-team"><span>${esc(t.name)}</span><div class="form-badges">${records.length?records.map(v=>{const home=sameTeam(v.home,t),a=v.score[home?0:1],b=v.score[home?1:0],r=a>b?'W':a===b?'D':'L';return `<span class="${r}" title="${esc(matchNames(v))} ${v.score.join(':')}">${{W:'胜',D:'平',L:'负'}[r]}</span>`}).join(''):'<small>暂无记录</small>'}</div></div>`}).join('');
  const encounters=previous.filter(v=>(sameTeam(v.home,m.home)&&sameTeam(v.away,m.away))||(sameTeam(v.home,m.away)&&sameTeam(v.away,m.home))).slice(0,5);
  $('#history').innerHTML=`<div class="forms">${forms}</div><p class="h2h-note">左侧为最新赛果，仅包含已采集的五大联赛比赛；不代表完整近 5 场战绩。</p>${encounters.length?`<table><caption class="meta" style="text-align:left">已采集的双方历史交锋</caption><thead><tr><th>日期 / 主队</th><th>比分</th><th>客队</th></tr></thead><tbody>${encounters.map(v=>`<tr><td><small>${esc(v.kickoff.slice(0,10))}</small><br>${esc(v.home.name)}</td><td class="num">${v.score.join(' : ')}</td><td>${esc(v.away.name)}</td></tr>`).join('')}</tbody></table>`:'<div class="history-empty">采集范围内暂无双方历史交锋记录。</div>'}<p class="prediction-foot">覆盖最近 12 个完整月份及当月；历史交锋不包含杯赛。球队按 ESPN ID 匹配。</p>`;
}
function renderBacktest() {
  const r=window.MATCHDAY_MODEL;if(!r)return;
  const d=r.heldout.deployed,b=r.heldout.baseline,u=r.heldout.leaguePrior,pct=v=>(v*100).toFixed(2)+'%';
  $('#backtestReport').innerHTML=`${window.renderOutcomeResearch?.()||''}<details class="older-research"><summary>较早的回测与辅助比分实验</summary>${window.renderScoreResearch?.()||''}<p><strong>胜平负命中 ${d.correct} / ${d.n} 场（${pct(d.accuracy)}）</strong> · 原统计模型 ${pct(b.accuracy)}</p><p class="meta">测试区间：${esc(r.splits.test.from.slice(0,10))} 至 ${esc(r.splits.test.to.slice(0,10))}；${r.splits.test.total-d.n} 场因样本不足未预测。以上是历史命中率，不是下一场比赛的胜率。</p><details style="margin-top:12px"><summary>查看优化结果、概率校准与回测方法</summary><div class="table-wrap"><table><thead><tr><th>方案</th><th>胜平负准确率</th><th>对数损失 ↓</th><th>Brier ↓</th><th>分箱误差 ECE ↓</th></tr></thead><tbody>${[['原统计模型',b],['优化后（已上线）',d],['联赛频率基线',u]].map(([name,v])=>`<tr><td>${name}</td><td>${pct(v.accuracy)}</td><td>${v.logLoss.toFixed(4)}</td><td>${v.brier.toFixed(4)}</td><td>${pct(v.ece)}</td></tr>`).join('')}</tbody></table></div><p class="prediction-foot">准确率的描述性 95% 区间：${d.accuracyCI95.map(pct).join('–')}。辅助指标：单比分命中率 ${pct(d.exactScore)}，比分三选一命中率 ${pct(d.top3Score)}。比分概率未单独校准；比赛间可能相关，置信区间不能视为保证。</p><p class="prediction-foot">按 UTC 日期分组顺序划分：历史准备 ${r.splits.warmup.total} 场 → 调参 ${r.splits.tuning.total} 场 → 校准 ${r.splits.calibration.total} 场（可用 ${r.calibration.n} 场） → 测试 ${r.splits.test.total} 场。36 组参数按调参集对数损失选择；42 组温度/平局修正在独立校准集比较，不使用测试结果调参。</p><p class="prediction-foot">选中近 ${r.parameters.recent} 场、均值收缩 ${r.parameters.shrink} 场、交锋权重 ${r.parameters.h2hWeight*100}%。校准最优为温度 1、修正 0，即不额外校准。测试集 ECE 从 ${pct(b.ece)} 变为 ${pct(d.ece)}，未改善，不能宣称概率已准确校准。</p><p class="prediction-foot">历史赛前赔率可用 ${r.historicalOddsEligible} 场，因此赔率只作对照，不参与当前模型。回测覆盖有足够历史的五大联赛比赛，并非已验证的历史开售子集。档案可能含赛后更正；滚动预测允许较早比赛的结果用于之后比赛，但参数冻结。</p><h3>概率可靠性：预测最高概率与实际命中率</h3><div class="table-wrap"><table><thead><tr><th>概率区间</th><th>场数</th><th>平均预测概率</th><th>实际命中率</th></tr></thead><tbody>${d.reliability.filter(v=>v.n).map(v=>`<tr><td>${Math.round(v.lower*100)}–${Math.round(v.upper*100)}%</td><td>${v.n}</td><td>${pct(v.confidence)}</td><td>${pct(v.accuracy)}</td></tr>`).join('')}</tbody></table></div><p class="prediction-foot"><a href="reports/backtest.json" target="_blank" rel="noopener">下载完整回测报告</a> · <a href="https://github.com/kongkongzhang03-svg/matchday-sporttery/tree/main/research" target="_blank" rel="noopener">冻结数据与逐场预测</a>。回测数据截至 ${esc(timeText(r.asOf))}；不是实时累计命中率。</p></details></details>`;
}
function renderRecords() {
  const canSettle=account.records.some(r=>r.status==='pending'&&data.matches.some(m=>m.id===r.matchId&&['finished','cancelled'].includes(m.status)));
  $('#settleButton').disabled=!canSettle;
  $('#records').innerHTML=account.records.length?[...account.records].reverse().map(r=>`<article class="record"><div><strong>${esc(window.MATCHDAY_I18N.recordNames(r.names))}</strong><small>${esc(timeText(r.created))}</small></div><div>${labels[r.outcome]} <span class="num">@ ${r.odds.toFixed(2)}</span><small>投入 ${fmt(r.stake)} 积分</small></div><div class="record-result ${r.status==='won'?'positive':r.status==='lost'?'negative':''}"><strong>${{pending:'等待确认赛果',won:'猜中',lost:'未猜中',refunded:'比赛取消，已退还'}[r.status]}</strong><small>${r.status==='pending'?'不会自动使用模拟结果结算':'返还 '+fmt(r.payout)+' 积分'}</small></div></article>`).join(''):'<div class="empty">暂无本地预测记录。<br><small>数据新鲜且比赛未开赛时，可在赔率按钮中选择结果。</small></div>';
}
function render() {
  const titles={overview:['看见比赛的另一面','赛事概览','焦点赛事'],matches:['让每一场比赛有据可查','赔率赛事','赔率赛事'],favorites:['你的主场，随时掌握','我的关注','已关注赛事'],records:['把判断，留在赛场','我的预测','']};const t=titles[view];
  $('#pageTitle').innerHTML=t[0]+'<span style="color:var(--accent)">.</span>';$('#crumbTitle').textContent=t[1];$('#fixturesTitle').textContent=t[2];
  document.querySelectorAll('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===view);b.toggleAttribute('aria-current',b.dataset.view===view);if(b.dataset.view===view)b.setAttribute('aria-current','page');});
  $('#fixturesSection').hidden=view==='records';$('#recordsSection').hidden=view!=='records';$('#dateControl').hidden=view==='records';$('#backtestSection').hidden=view!=='overview';renderBacktest();renderHealth();renderMetrics();renderFixtures();renderDetail();renderRecords();
}
function setView(v,navigating=false){visibleLimit=60;view=['overview','matches','favorites','records'].includes(v)?v:'overview';render();if(navigating){window.scrollTo({top:0,left:0,behavior:'instant'});$('#pageTitle').setAttribute('tabindex','-1');$('#pageTitle').focus({preventScroll:true});}}
function navigate(v){if(location.hash==='#'+v)setView(v,true);else location.hash=v;}
function validateData(payload) {
  if(payload?.schemaVersion!==1 || !Array.isArray(payload.matches)) return false;
  return payload.matches.every(m=> {
    const identity=typeof m.id==='string' && typeof m.home?.name==='string' && typeof m.away?.name==='string' && typeof m.league==='string' && Number.isFinite(Date.parse(m.kickoff));
    const prices=!m.odds || (Array.isArray(m.odds) && m.odds.length===3 && m.odds.every(n=>Number.isFinite(n)&&n>1));
    const score=!m.score || (Array.isArray(m.score) && m.score.length===2 && m.score.every(n=>Number.isInteger(n)&&n>=0));
    const probability=!m.probability || (Array.isArray(m.probability) && m.probability.length===3 && m.probability.every(n=>Number.isFinite(n)&&n>=0&&n<=100));
    return identity && prices && score && probability;
  });
}
async function refresh() {
  if(loading)return;loading=true;$('#refreshButton').disabled=true;$('#refreshButton').textContent='读取中…';
  try {
    const options={cache:'no-store',signal:AbortSignal.timeout(15000)};
    const base=window.MATCHDAY_CONFIG?.dataBase||'./data/';
    const cacheKey='?snapshot='+Math.floor(Date.now()/60000);
    const responses=await Promise.all([fetch(base+'matches.json'+cacheKey,options),fetch(base+'sync.json'+cacheKey,options)]);
    if(responses.some(r=>!r.ok))throw Error('Data request failed');
    const [next,status]=await Promise.all(responses.map(r=>r.json()));
    if(!validateData(next)||status?.schemaVersion!==1||!status.feeds)throw Error('Invalid dataset');
    data={...next,matches:next.matches.map(m=>({...m,home:window.MATCHDAY_I18N.team(m.home),away:window.MATCHDAY_I18N.team(m.away)}))};forecast=window.MATCHDAY_PREDICTIONS.create(data.matches,Date.now(),window.MATCHDAY_MODEL?.parameters);health=status;const current=$('#leagueFilter').value;$('#leagueFilter').innerHTML='<option value="">全部联赛</option>'+[...new Set(data.matches.filter(offered).map(m=>m.league))].sort().map(l=>`<option value="${esc(l)}">${esc(l)}</option>`).join('');$('#leagueFilter').value=current;
  } catch {health={...health,status:'load-error'};} finally {loading=false;$('#refreshButton').disabled=false;$('#refreshButton').textContent='刷新已发布数据';render();}
}
function openBet(id,outcome) {
  const m=data.matches.find(m=>m.id===id);if(!m||!canPredict(m)){toast('比赛已开赛或赔率数据已过期，暂时不能提交。');return;}
  if(account.records.some(r=>r.matchId===id)){toast('这场比赛已经保存过预测，请查看“我的预测”。');return;}
  selectedBet={matchId:id,outcome,odds:m.odds[outcome],snapshotAt:m.listObservedAt};$('#betMatch').textContent=matchNames(m);$('#betOutcome').textContent=labels[outcome];$('#betOdds').textContent='@ '+selectedBet.odds.toFixed(2);$('#availableBalance').textContent=`（可用 ${fmt(account.balance)}）`;$('#stake').value=100;$('#betError').textContent='';$('#stake').removeAttribute('aria-invalid');estimate();$('#betDialog').showModal();$('#stake').focus();
}
function estimate(){const n=Number($('#stake').value);$('#estimatedReturn').textContent=selectedBet&&Number.isFinite(n)&&n>=10?fmt(Math.round(n*selectedBet.odds*100)/100)+' 积分':'—';}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.dataset.resetFilters){$('#dateFilter').value='';$('#leagueFilter').value='';$('#search').value='';navigate('matches');return;}
  if(b.dataset.more){visibleLimit+=60;renderFixtures();return;}
  if(b.dataset.view){navigate(b.dataset.view);return;}
  if(b.dataset.select){selected=b.dataset.select;renderFixtures();renderDetail();if(matchMedia('(max-width:960px)').matches)$('#detailSection').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});}
  if(b.dataset.favorite){const id=b.dataset.favorite,index=account.favorites.indexOf(id);if(index<0)account.favorites.push(id);else account.favorites.splice(index,1);const persisted=save();render();toast(persisted?(index<0?'已关注比赛':'已取消关注'):'本次已保存，但浏览器存储不可用，关闭后会丢失。');}
  if(b.dataset.bet){const [id,outcome]=b.dataset.bet.split(',');openBet(id,Number(outcome));}
});
['#dateFilter','#leagueFilter'].forEach(s=>$(s).addEventListener('change',render));$('#search').addEventListener('input',render);$('#clearDate').onclick=()=>{$('#dateFilter').value='';render();};$('#refreshButton').onclick=refresh;$('#walletButton').onclick=()=>navigate('records');$('#closeDialog').onclick=()=>$('#betDialog').close();$('#betDialog').addEventListener('close',()=>selectedBet=null);$('#stake').addEventListener('input',estimate);
$('#betForm').addEventListener('submit',e=>{
  e.preventDefault();if(!selectedBet)return;const m=data.matches.find(m=>m.id===selectedBet.matchId),stake=Number($('#stake').value);let error='';
  if(!m||!canPredict(m))error='数据已过期或比赛已开赛，无法保存。';else if(!Number.isSafeInteger(stake)||stake<10)error='请输入至少 10 的整数积分。';else if(stake>account.balance)error='积分不足，请减少投入。';else if(account.records.some(r=>r.matchId===m.id))error='该比赛已经保存过预测。';else if(m.odds[selectedBet.outcome]!==selectedBet.odds){selectedBet.odds=m.odds[selectedBet.outcome];selectedBet.snapshotAt=m.listObservedAt;$('#betOdds').textContent='@ '+selectedBet.odds.toFixed(2);estimate();error='赔率已更新，请查看新赔率后再次确认。';}
  if(error){$('#betError').textContent=error;$('#stake').setAttribute('aria-invalid','true');$('#stake').focus();return;}
  account.balance=Math.round((account.balance-stake)*100)/100;account.records.push({...selectedBet,names:matchNames(m),stake,status:'pending',payout:0,created:new Date().toISOString()});const persisted=save();$('#betDialog').close();render();toast(persisted?'已保存本地预测，等待确认赛果。':'已保存到本次页面内存；浏览器存储不可用，关闭后会丢失。');
});
$('#settleButton').onclick=()=>{let count=0,total=0;account.records.forEach(r=>{if(r.status!=='pending')return;const m=data.matches.find(m=>m.id===r.matchId);if(!m)return;if(m.status==='cancelled'){r.status='refunded';r.payout=r.stake;}else if(m.status==='finished'&&m.score){const actual=m.score[0]>m.score[1]?0:m.score[0]===m.score[1]?1:2;r.status=actual===r.outcome?'won':'lost';r.payout=r.status==='won'?Math.round(r.stake*r.odds*100)/100:0;}else return;r.settledAt=new Date().toISOString();r.result=m.score;total+=r.payout;count++;});account.balance=Math.round((account.balance+total)*100)/100;const persisted=save();render();toast(`已结算 ${count} 条预测，返还 ${fmt(total)} 积分。${persisted?'':'浏览器存储不可用。'}`);};
window.addEventListener('hashchange',()=>setView(location.hash.slice(1),true));document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});setInterval(()=>{if(!document.hidden)refresh();},60000);setView(location.hash.slice(1));refresh();
