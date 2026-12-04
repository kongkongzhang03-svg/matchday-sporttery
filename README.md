# MATCHDAY · 足球数据看板

网站：https://matchday-sporttery.netlify.app/

独立仓库：`kongkongzhang03-svg/matchday-sporttery`。保留原仓库与站点地址，当前数据源已切换至 **ESPN**，不再标注为中国竞彩网数据。

## 数据与覆盖

- 比赛、比分、比赛状态、球队 ID、部分比赛统计：ESPN 公开 scoreboard JSON。
- 五大联赛：英超 `eng.1`、西甲 `esp.1`、德甲 `ger.1`、意甲 `ita.1`、法甲 `fra.1`。
- 入口示例：`https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=202612`。采用按月查询；日期范围形式经实测不可用。
- 当前月赛程每次任务更新，月底最后 7 天额外查询下个月。保留最近 12 个完整月份及当月；历史交锋和球队近况只统计此范围内的联赛比赛，不包含杯赛及其他联赛。
- 已结束的历史月份缓存：上月每日复核，更早月份每周复核。首次需初始化约 65 个请求，日常通常只需 5 个。每次最多并行 3 个请求。历史缓存和失败状态写入 `sync.json`。
- 赔率来自 ESPN 返回的提供方，目前实测为 DraftKings。只使用同一提供方完整的常规时间主胜、平局、客胜 moneyline，转换为十进制并显示提供方。不与让球、总进球或不同提供方拼接；不使用旧开盘报价填充缺失的当前报价。
- 美式赔率换算：正数 `1 + price/100`，负数 `1 + 100/abs(price)`；保留 6 位用于计算，页面显示 2 位。采集时间不等于报价时间，ESPN 此接口未给出单项报价时间。并非每场比赛都有赔率。
- 赔率走势从本站首次观察开始积累，每场最多 144 个快照。既有历史赛果不代表存在历史赔率；未采集的历史走势不会补造。完场后保留已观察到的赛前报价及原采集时间。
- 来源明确标记进行中才显示进行中；确认 `STATUS_FULL_TIME` 且有有效比分才显示已确认赛果。赛前默认 0 分不显示为真实比分。延期、取消、加时、点球与未确认状态不会被误当成常规时间胜平负结果。
- 控球率、射门、射正、角球有返回才显示，缺失显示“暂无数据”。不提供逐秒推送或完整赛场事件流。

ESPN 公开接口无需本项目保存账号密钥，但不是有稳定性保证的商业 API；接口结构和覆盖可能变化。每个分区失败时保留原记录并显示失败及时间，不替换为演示数据。旧 `fetch_sporttery.py` 保留为未启用的适配器及回归测试；定时任务不再请求被拦截的竞彩网接口。

## 自动更新与发布

GitHub Actions 工作流 `.github/workflows/sync-data.yml` 每小时第 7、17、27、37、47、57 分钟运行 `python scripts/fetch_espn.py`，支持手动触发。GitHub 调度可能延迟或丢弃任务，不能保证严格每 10 分钟准点执行；公开仓库长期无活动也可能停用定时任务。

成功数据在 `site/data/matches.json`，源状态在 `site/data/sync.json`。异常不会清空最近成功的分区；测试通过、快照提交成功和源抓取成功分开报告，抓取不完整时工作流仍会显示失败。

Netlify 发布目录为 `site/`。`site/_redirects` 将两个 `/data/*.json` 固定路径代理到本仓库 `main/site/data/`，覆盖部署时的旧文件。看板每分钟检查新快照，隐藏标签页暂停；数据提交无需整站重部署。GitHub/CDN 缓存和调度会影响最终到达时间。本站无需访客登录。

`site/index.html` 为真实数据入口；`site/demo.html` 是明确标注虚构数据的独立演示版，不会作为真实数据自动后备。

## 市场参考与积分

市场参考为归一化赔率倒数 `(1/odds_i) / sum(1/odds_j)`，不是预测模型、推荐或真实胜率。

免费积分、关注、预测记录仅保存在浏览器。只有新鲜数据、完整赔率、尚未开赛的比赛可提交；每场只允许一条预测。确认常规时间赛果后可手动结算，取消退还积分，不重复发放。来源 ID 加 `espn:` 前缀，避免和旧数据混淆。历史结果更正后，已结算记录需人工复核。无充值或提现。

## 本地验证

```sh
python -m unittest discover -s tests -v
node --check site/app.js
python scripts/fetch_espn.py
python -m http.server 8080 --directory site
```

`tests/browser.cjs` 使用明确合成数据验证缺失字段、真实统计展示、进行中状态、赔率参考、积分与过期限制；测试数据不会发布。通过 `PLAYWRIGHT_MODULE`、`CHROMIUM_EXECUTABLE` 可指定本机 Playwright 与 Chromium。

工作流只用仓库内置 `GITHUB_TOKEN` 写入本仓库；`.tools/`、`.netlify/`、`.env`、测试截图均被忽略，不发布凭据。本项目与 ESPN、赔率提供方或中国竞彩网均无隶属关系。
