const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');

(async()=>{
  const root=path.resolve(__dirname,'../site');
  const prefix=process.env.TEST_BASE_PATH||'';
  const server=http.createServer((req,res)=>{
    let relative=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(prefix){
      if(relative===prefix){res.writeHead(301,{Location:prefix+'/'});res.end();return;}
      if(!relative.startsWith(prefix+'/')){res.writeHead(404);res.end();return;}
      relative=relative.slice(prefix.length);
    }
    const file=path.resolve(root,'.'+(relative==='/'?'/index.html':relative));
    if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
    fs.readFile(file,(error,body)=>{if(error){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':'text/html');res.end(body);});
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const url=`http://127.0.0.1:${server.address().port}${prefix}`;
    await page.route('**/matches.json*',route=>route.fulfill({json:{schemaVersion:1,matches:[]}}));
    await page.route('**/sync.json*',route=>route.fulfill({json:{schemaVersion:1,status:'pending',feeds:{}}}));
    await page.goto(url);await page.waitForFunction(()=>document.querySelector('#refreshButton').disabled===false);
    assert.equal(await page.locator('.fixture').count(),0);
    assert.match(await page.locator('#fixtures').textContent(),/等待真实数据连接/);
    await page.unroute('**/matches.json*');await page.unroute('**/sync.json*');
    const now=new Date().toISOString();
    const example={id:'991',number:'测试001',league:'测试联赛',home:{id:'1',name:'测试主队'},away:{id:'2',name:'测试客队'},kickoff:new Date(Date.now()+7200000).toISOString(),status:'scheduled',score:null,statistics:null,odds:[2.1,3.5,3],probability:[45.5,27.2,27.3],listObservedAt:now,inCurrentList:true,oddsHistory:[{at:now,odds:[2.1,3.5,3]}]};
    let dataset={schemaVersion:1,matches:[example,{...example,id:'no-odds',odds:null},{...example,id:'past',kickoff:new Date(Date.now()-3600000).toISOString()},{...example,id:'postponed',status:'postponed'}]},health={schemaVersion:1,status:'ok',feeds:{fixtures:{status:'ok',lastSuccessAt:now},results:{status:'ok',lastSuccessAt:now}}};
    await page.route('**/matches.json*',route=>route.fulfill({json:dataset}));
    await page.route('**/sync.json*',route=>route.fulfill({json:health}));
    await page.locator('#refreshButton').click();await page.waitForSelector('.fixture');assert.equal(await page.locator('.fixture').count(),1);assert.equal(await page.locator('#metricTotal').textContent(),'01');
    assert.match(await page.locator('#stats').textContent(),/暂无数据/);
    assert.match(await page.locator('#prediction').textContent(),/样本不足/);
    assert.match(await page.locator('#oddsChart').textContent(),/至少 2 个快照/);
    await page.locator('[data-favorite="991"]').click();assert.equal(await page.locator('#favCount').textContent(),'1');
    await page.locator('[data-bet="991,0"]').first().click();await page.locator('#stake').fill('2000');await page.locator('#betForm button[type=submit]').click();assert.match(await page.locator('#betError').textContent(),/积分不足/);
    await page.locator('#stake').fill('100');await page.locator('#betForm button[type=submit]').click();assert.equal(await page.locator('#balance').textContent(),'900');
    await page.locator('[data-bet="991,0"]').first().click();assert.equal(await page.locator('#betDialog').isVisible(),false);
    dataset.matches[0]={...example,status:'finished',score:[2,1],inCurrentList:false,statistics:{possession:[56.6,43.4],shots:[12,9],shotsOnTarget:[1,4],corners:[5,1]}};
    await page.locator('#refreshButton').click();await page.waitForFunction(()=>document.querySelector('#refreshButton').disabled===false);
    assert.equal(await page.locator('.fixture').count(),0); // Finished games remain available for settlement only.
    await page.locator('[data-view=records]').click();await page.locator('#settleButton').click();assert.equal(await page.locator('#balance').textContent(),'1,110');assert.equal(await page.locator('#settleButton').isDisabled(),true);
    await page.reload();await page.waitForFunction(()=>document.querySelector('#refreshButton').disabled===false);assert.equal(await page.locator('#balance').textContent(),'1,110');
    await page.locator('[data-view=overview]').click();
    dataset.matches[0]={...example,id:'992',listObservedAt:new Date(Date.now()-3600000).toISOString()};health.feeds.fixtures.lastSuccessAt=dataset.matches[0].listObservedAt;
    await page.locator('#refreshButton').click();await page.waitForFunction(()=>document.querySelector('#refreshButton').disabled===false);assert.equal(await page.locator('[data-bet="992,0"]').first().isDisabled(),true);assert.match(await page.locator('#sourceBanner').textContent(),/超过 30 分钟/);
    assert.equal(await page.locator('.fixture').count(),1); // Stale data must remain visible.
    assert.equal(await page.locator('#metricTotal').textContent(),'01');
    assert.equal(await page.locator('#metricFinished').textContent(),'00');
    assert.match(await page.locator('#predictionAvailability').textContent(),/仍可查看比赛/);
    assert.match(await page.locator('#topStatus').textContent(),/更新延迟/);
    await page.route('**/matches.json*',route=>route.abort());
    await page.locator('#refreshButton').click();await page.waitForFunction(()=>document.querySelector('#refreshButton').disabled===false);
    assert.equal(await page.locator('.fixture').count(),1); // Transient fetch failures cannot clear loaded matches.
    assert.match(await page.locator('#sourceBanner').textContent(),/继续展示上次/);
    await page.unroute('**/matches.json*');await page.route('**/matches.json*',route=>route.fulfill({json:dataset}));
    await page.locator('#search').fill('不存在的球队');
    assert.equal(await page.locator('.fixture').count(),0);
    assert.match(await page.locator('#fixtures').textContent(),/仍有 1 场/);
    await page.locator('[data-reset-filters]').click();await page.waitForSelector('.fixture');
    assert.equal(await page.locator('#search').inputValue(),'');
    await page.locator('[data-view=overview]').click();
    dataset.matches[0]={...example,status:'live',score:[1,0],displayClock:"62'",inCurrentList:false};health.feeds.fixtures.lastSuccessAt=now;
    await page.locator('#refreshButton').click();await page.waitForFunction(()=>document.querySelector('#refreshButton').disabled===false);
    assert.equal(await page.locator('.fixture').count(),0); // Live games are no longer offered as pregame markets.
    assert.match(await page.locator('#sourceBanner').textContent(),/ESPN/);
    assert.match(await page.locator('.outcome-research').textContent(),/17\/44/);
    assert.match(await page.locator('.outcome-research').textContent(),/未发现可靠改善/);
    await page.locator('.outcome-research > details > summary').last().click();
    await page.waitForFunction(()=>document.querySelector('#outcomeMonitor').textContent.includes('已留档'));
    assert.match(await page.locator('#outcomeMonitor').textContent(),/尚无已评分|已评分/);
    await page.locator('.older-research > summary').click();
    assert.match(await page.locator('.score-research').textContent(),/线上继续使用 v2/);
    assert.match(await page.locator('.score-research').textContent(),/31\/353/);
    await page.locator('.score-research summary').click();
    assert.match(await page.locator('.score-research').textContent(),/没有独立的报价时间/);
    assert.match(await page.locator('.score-research').textContent(),/不是|不能代表中国竞彩赔率/);
    assert.ok(await page.locator('.score-research [tabindex="0"]').count()>=2);
    for(const width of [375,768,1024,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`overflow at ${width}`);}
    await page.setViewportSize({width:375,height:812});
    await page.evaluate(()=>{const frame=document.createElement('iframe');frame.id='nl-badge-frame';frame.srcdoc='<p>Hosting badge</p>';frame.style.cssText='position:fixed;bottom:0;right:0;width:197px;height:64px;z-index:2147483645;border:0';document.body.append(frame);});
    for(const tab of ['matches','favorites','records','overview']){
      await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
      await page.locator(`[data-view=${tab}]`).click();
      await page.waitForFunction(tab=>location.hash==='#'+tab&&scrollY===0,tab);
      assert.equal(await page.locator(`[data-view=${tab}]`).getAttribute('aria-current'),'page');
      assert.equal(await page.locator('#recordsSection').isVisible(),tab==='records');
    }
    await page.evaluate(()=>document.querySelector('#nl-badge-frame').remove());
    await page.unroute('**/matches.json*');await page.unroute('**/sync.json*');await page.locator('#refreshButton').click();await page.waitForFunction(()=>document.querySelector('#refreshButton').disabled===false);
    fs.mkdirSync(path.resolve(__dirname,'../test-results'),{recursive:true});
    await page.screenshot({path:path.resolve(__dirname,'../test-results/desktop.png'),fullPage:true});
    await page.setViewportSize({width:375,height:812});await page.screenshot({path:path.resolve(__dirname,'../test-results/mobile.png'),fullPage:true});
    await page.goto(url+'/demo.html');assert.equal(await page.locator('.fixture').count(),3);assert.match(await page.locator('body').textContent(),/演示数据/);
    assert.deepEqual(errors,[]);
    console.log('PASS: honest empty state, no fabricated stats, odds reference, favorites, points, duplicate prevention, confirmed-result settlement, reload persistence, stale lockout, 4 widths, separate demo; no browser errors.');
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
