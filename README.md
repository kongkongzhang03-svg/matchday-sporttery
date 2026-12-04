# MATCHDAY · 中国竞彩网数据看板

独立项目：`kongkongzhang03-svg/matchday-sporttery`。不包含原 Sites 项目的 `.git` 历史、发布身份或凭据。

## 网站

静态目录 `site/`，Netlify 项目 `matchday-sporttery`。无访客登录功能；本地积分和关注保存在浏览器。

`site/index.html` 为真实数据入口。`site/demo.html` 为独立演示版，明确标注虚构数据；真实接口失败不会自动使用演示数据填充。运行 `python -m http.server 8080 --directory site` 后访问本地 8080 端口。

## 数据链路

GitHub Actions 每小时第 7、17、27、37、47、57 分钟抓取官方公开接口，亦支持手动运行。GitHub 调度可能延迟或丢弃任务，不是严格计时器。公共仓库连续 60 天无活动时定时任务可能被 GitHub 禁用。

- 赛程及普通胜平负 HAD：`https://webapi.sporttery.cn/gateway/jc/football/getMatchListV1.qry?clientCode=3001&isFix=0&poolCode=hhad`，只读取返回的 `had.h/d/a`，不把 HHAD 让球赔率混入普通胜平负。
- 近期赛果：`https://webapi.sporttery.cn/gateway/uniform/football/getUniformMatchResultV1.qry`，使用 `clientCode=3001`、`matchBeginDate`、`matchEndDate`、`pageNo`、`pageSize`。
- 每次回查 7 天，保留最近 30 天的已采集记录；历史战绩仅限采集范围。
- 赔率历史从部署后的采样开始积累，每场最多保留 144 个快照；不生成历史走势。
- `site/data/matches.json` 保存成功数据，`site/data/sync.json` 保存每个源最近尝试与成功时间及错误。
- 请求超时、异常结构、HTML 防护页或 HTTP 567 会被记录；失败不覆盖上次成功数据。不会绕过验证码、登录、防护或使用代理池。
- 首次没有抓取成功时看板显示“等待官方数据连接”。默认不含任何真实赛事样本，不能把测试通过当作官方接口连通成功。
- 未提供的控球率、射门、射正和角球显示暂无数据。不会按开赛时间假造“进行中”、比分或完场状态。

`site/config.js` 使用同源 `/data/`。Netlify 通过 `site/_redirects` 将两个 JSON 路径强制代理到本仓库 `main/site/data/` 的公开 raw 文件，覆盖部署包里的旧快照。网页每分钟带时间参数重读快照，隐藏标签页停止刷新。仓库数据提交无需 Netlify 整站重部署，浏览器也无需直接连接 GitHub；GitHub/CDN 和调度延迟可能影响到达时间。页面无法取得远程文件时显示错误，不暗中切换为演示数据。本地静态预览仍读取本地 JSON。

看板显示最近尝试时间、两类数据各自的成功时间及错误，并链接到 Actions 运行记录。运行超过 20 分钟没有新尝试时提示延迟。Actions 保持真实失败状态，运行摘要列出每个源的状态；不会把健康状态成功发布等同于赛事抓取成功。

## 市场参考与积分

市场参考权重为 `(1 / odds_i) / sum(1 / odds_j)`，归一化为 100%，不是预测模型、官方推荐或真实胜率。没有凭空生成的参考比分。

本地积分为免费娱乐功能，每场限一条预测，保存时锁定赔率；只有新鲜（30 分钟内）且成功采集的未来比赛允许提交。按照来源明确确认的常规时间赛果结算，取消比赛退回积分，重复点击不会重复发放。数据存储在浏览器，可被用户改动，不可当作生产账务。赛果更正后的已结算记录需人工复核，本版本不会静默重算历史余额。

## 验证

```sh
python -m unittest discover -s tests -v
node --check site/app.js
python scripts/fetch_sporttery.py
```

采集测试全部使用明确的合成数据，只在测试中使用。浏览器测试 `tests/browser.cjs` 需 Playwright，可通过 `PLAYWRIGHT_MODULE` 与 `CHROMIUM_EXECUTABLE` 指定本机安装；测试截图写入被忽略的 `test-results/`。

## 发布与维护

GitHub Actions 使用仓库内置 `GITHUB_TOKEN`，仅授予 `contents: write`，没有第三方抓取密钥。仓库应公开，以便无登录访客读取 raw JSON。Netlify 发布目录为 `site`，不发布脚本、测试和任何本机凭据。`.netlify/`、`.tools/`、`.env` 均被忽略。

如果官方持续拒绝请求，Actions 会失败并保留最近成功数据。需要等待官方服务恢复，或由运营者取得允许使用的数据访问方式；不把切换来源、关闭验证或绕过防护作为自动后备手段。

来源：[中国竞彩网](https://www.sporttery.cn/)。本站是独立看板，与官方无隶属关系。源数据的权利属于其权利人。
