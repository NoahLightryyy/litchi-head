<div align="center">

<h1>Litchi Head · 荔枝头</h1>

<p><strong>把 A 股行情、证据核对和多位 AI 分析师的讨论放进同一个可以走进去的 3D 世界</strong></p>

<p>
  <a href="README.md"><img alt="简体中文" src="https://img.shields.io/badge/%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-2B2B2B?style=for-the-badge"></a>
  <a href="README.en.md"><img alt="English" src="https://img.shields.io/badge/English-E8E8E8?style=for-the-badge"></a>
</p>

<p>
  <a href="https://github.com/NoahLightryyy/litchi-head/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/NoahLightryyy/litchi-head/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License: AGPL v3" src="https://img.shields.io/badge/license-AGPL_v3-blue"></a>
  <img alt="Python 3.12 | 3.13" src="https://img.shields.io/badge/Python-3.12_%7C_3.13-3776AB?logo=python&logoColor=white">
  <img alt="LangGraph" src="https://img.shields.io/badge/LangGraph-1C3C3C?logo=langgraph&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white">
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white">
  <img alt="Three.js" src="https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white">
</p>

<p><a href="#能做什么">能做什么</a> · <a href="#界面">界面</a> · <a href="#快速开始">快速开始</a> · <a href="#工作原理">工作原理</a> · <a href="#技术要点">技术要点</a> · <a href="#评测与局限">评测与局限</a></p>

<a href="assets/screenshots/3d-hub.jpg"><img alt="3D 首页：市场总览、行业星系、全市场漏斗等模块排成可转动的圆盘" src="assets/screenshots/3d-hub.jpg" width="100%"></a>

<sub>3D 首页：转动圆盘选择模块，点击进入</sub>

</div>

Litchi Head 是一个在自己电脑上运行的 A 股研究平台。你可以从市场、板块、股票或 ETF 进入，查看行情、财务、新闻和政策；需要更深入的判断时，由多位 AI 分析师分别给出观点、互相复核，再经过独立评审和风控审阅。

它重点解决一个问题：**AI 的结论依据是什么，数据不够时会不会硬编？** 数据都带来源和时间；关键数据互相冲突时停止分析并说明原因，不会照常给出结论。

> [!IMPORTANT]
> 本项目用于研究辅助，不构成投资建议，也不会连接券商自动下单。

## 能做什么

| | |
|---|---|
| **看市场** | 三大指数、行业资金流、涨跌幅榜；每个行业是一颗星球，点开查看成分股 |
| **查个股和 ETF** | K 线与技术指标、财务、资金流向、公告、新闻和相关政策，集中在一个场景里 |
| **组织 AI 讨论** | 分析师与投资流派各自判断、互相复核，再由独立评审汇总；离开页面后可以恢复进度 |
| **筛选候选股** | 用三年年报、现金流、负债和流动性筛选全市场，再打分列出 10 个研究候选 |
| **检查自己的判断** | 写下“什么情况说明我看错了”，系统用最新财报和收盘价逐条检查；历史研究与沪深300 对比复盘 |
| **中英文、3D/2D** | 界面可切换英文；默认 3D，点右上角「2D」切回传统布局 |

## 界面

2026-12-16 本地运行实拍，红涨绿跌。点击图片查看原尺寸。

| 行业星系：球越大，资金流越大 | 市场总览：三大指数与涨跌幅榜 |
|---|---|
| [![行业星系：每个行业一颗星球，红涨绿跌](assets/screenshots/3d-galaxy.jpg)](assets/screenshots/3d-galaxy.jpg) | [![3D 市场总览：三大指数塔与行业涨跌幅榜](assets/screenshots/3d-market.jpg)](assets/screenshots/3d-market.jpg) |
| **K 线馆：均线、MACD、KDJ、RSI 与信号** | **产业链：已核验资料图（半导体设备）** |
| [![恒瑞医药 3D 日线与技术指标](assets/screenshots/3d-kline.jpg)](assets/screenshots/3d-kline.jpg) | [![半导体设备产业链 3D 图](assets/screenshots/3d-chain.jpg)](assets/screenshots/3d-chain.jpg) |

**个股世界**：行情、财务、资金、资料馆与政策馆围成一圈

[![恒瑞医药的 3D 个股世界](assets/screenshots/3d-stock.jpg)](assets/screenshots/3d-stock.jpg)

<details>
<summary><b>查看 2D 界面</b>（2026-10-22 实拍）</summary>

[![2D 市场总览：三大指数与板块资金排行](assets/screenshots/market-overview.jpg)](assets/screenshots/market-overview.jpg)

| 个股 K 线与均线 | 新闻主题与来源追踪 |
|---|---|
| [![恒瑞医药历史日线与均线](assets/screenshots/stock-chart.jpg)](assets/screenshots/stock-chart.jpg) | [![新闻词云与半导体主题报道](assets/screenshots/news-topics.jpg)](assets/screenshots/news-topics.jpg) |

</details>

## 快速开始

**需要先安装**：Python 3.12+、Node.js 20+（建议 24）、pnpm 10.33.0（`npm install -g pnpm@10.33.0`）。

1. 下载代码：

   ```bash
   git clone https://github.com/NoahLightryyy/litchi-head.git
   ```

2. 打开 `litchi-head` 文件夹，双击启动：macOS 用 `start.command`，Windows 用 `start.bat`。首次运行会自动安装依赖并构建，需要几分钟，完成后自动打开浏览器。

3. 想使用 AI 研究，再打开一个终端，在 `litchi-head` 文件夹里存入 DeepSeek 密钥（保存在系统凭据管理器，不写进文件）：

   ```bash
   .venv/bin/python scripts/store-api-keys.py --set DEEPSEEK_API_KEY
   ```

   Windows 把 `.venv/bin/python` 换成 `.venv\Scripts\python`。存好后重新启动。

不设密钥也能看行情和图表。AI 研究会产生模型费用。停止服务：macOS 双击 `stop.command`，Windows 双击 `stop.bat`。

<details>
<summary><b>手动安装与开发模式</b></summary>

```bash
git clone https://github.com/NoahLightryyy/litchi-head.git
cd litchi-head
python -m venv .venv
source .venv/bin/activate  # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -e ".[dev]" -c constraints.txt
cp .env.example .env      # PowerShell: Copy-Item .env.example .env

# 交互式写入系统凭据管理器，不把密钥提交到仓库
python scripts/store-api-keys.py --set DEEPSEEK_API_KEY

corepack enable
corepack prepare pnpm@10.33.0 --activate
pnpm --dir frontend install --frozen-lockfile
```

在仓库根目录分别启动两个终端：

```bash
# 终端 1（已激活 Python 环境）
python -m uvicorn backend.main:app --reload --port 8000

# 终端 2
pnpm --dir frontend dev
```

打开 [Web 界面](http://localhost:3000) 或 [OpenAPI 文档](http://localhost:8000/docs)。首次部署需要一段时间积累新闻；关键数据源不可用时，AI 讨论会显示被阻断的原因。

提交前检查：

```bash
python scripts/check.py          # 静态检查 + 按改动选择测试
python scripts/check.py --full   # 完整非慢测子集
pnpm --dir frontend test
pnpm --dir frontend type-check
pnpm --dir frontend build
```

环境变量见 `.env.example`。

</details>

<details>
<summary><b>在海外网络使用</b></summary>

不需要改系统 DNS：后端启动时会启用备用域名解析，只在系统解析失败时介入，可用 `LITCHI_DNS_FALLBACK=0` 关闭。从海外连接国内行情源仍可能较慢或偶发超时。

</details>

<details>
<summary><b>全市场漏斗、证伪提醒与每日邮件（可选）</b></summary>

这三项都只调用公开数据源（东方财富财报与估值、腾讯日线、沪深交易所融资明细），不调用付费模型。

- **全市场漏斗** `POST /api/funnel/refresh` 开始一次后台筛选，`GET /api/funnel/latest` 查看结果。首次运行要下载全市场财报，约 5~10 分钟；之后有磁盘缓存。门槛与权重在 [config/market_funnel.yaml](config/market_funnel.yaml)，每行有中文注释。结果是研究候选，不是买入清单。
- **证伪笔记** `POST /api/falsification/notes` 记下买入理由和“出现什么情况说明看错了”（营收连续下滑、毛利率下降、现金流变差、亏损、跌破记录价 20%、ST 等；期间有送转或分红时，记录价先按前复权折算再比），`POST /api/falsification/check` 用最新财报和收盘价逐条检查。数据缺失时不判定为触发，并在 `warnings` 里说明。笔记保存在 `data/user_profiles/falsification.sqlite3`。
- **每日推送** 在 `.env` 设置 `LITCHI_DAILY_DIGEST=1` 后，后端每个工作日 18:00（`LITCHI_DAILY_DIGEST_TIME` 可改）自动运行漏斗和证伪检查，结果可在 `GET /api/daily-digest/latest/html` 查看。法定节假日不会跳过，节假日当天的结果与前一交易日相同。想收邮件，再填 `LITCHI_SMTP_HOST`、`LITCHI_SMTP_USER`、`LITCHI_DIGEST_TO`，授权码写入凭据管理器：

```bash
python scripts/store-api-keys.py --set LITCHI_SMTP_PASSWORD
```

已经在用 n8n 的话，可以不开内置定时：导入 [scripts/n8n/litchi-daily-digest.json](scripts/n8n/litchi-daily-digest.json)，它会调用 `POST /api/daily-digest/run?send=false` 并用 n8n 自己的邮件节点发送（这种方式不会给试用者发每日优选）。

- **每日优选（发给试用者）** 在「设置」页的「每日优选邮件订阅」里添加试用者的邮箱。对方先收到确认邮件，确认后才会在每日推送时收到漏斗研究候选；每人单独一封，带免责说明和退订方式，不包含你的证伪笔记。当天筛选没有成功完成时不发送。名单最多 50 位，保存在 `data/user_profiles/subscribers.sqlite3`。默认邮件里没有链接，请对方回复「确认」或「退订」，你在设置页手动处理；如果对方能访问这台电脑（例如同一局域网），在 `.env` 设 `LITCHI_PUBLIC_URL=http://你的局域网IP:8000`，邮件会带确认和退订链接。发给他人的选股名单可能涉及荐股合规问题，建议只用于家人朋友试用。

</details>

## 工作原理

```mermaid
flowchart LR
    A["行情 · 新闻<br/>财务 · 政策"] --> B["核对来源<br/>与时间"]
    B --> C{"证据够用吗"}
    C -- "不够或冲突" --> X["停止并说明原因"]
    C -- "够用" --> D["分析师与<br/>投资流派"]
    D --> E["互相复核"]
    E --> F["独立评审<br/>与汇总"]
    F --> G["风控与计划"]
    G --> H["人工审阅"]
    H --> I["记录与复盘"]
```

- **数据**：行情任一有效来源即可使用，多个来源互为备用；身份或价格冲突会阻断分析，覆盖不全时注明范围。
- **推断与事实分开**：有资料支撑的产业图和 AI 推断草图分开展示，草图标注“待核验”。
- **金额不交给模型算**：本金和仓位使用确定性计算。
- **模型**：所有调用经过统一的 [LLM 适配层](src/utils/llm.py)，当前默认 `deepseek-v4-pro` 非思考模式。

## 技术要点

| 技术问题 | 实现方式 | 代码入口 |
|---|---|---|
| 多角色分析如何保持结构一致？ | 使用 LangGraph 状态图组织分析、互评、独立评审与风控，以 Pydantic 校验跨模块数据 | [编排引擎](src/debate/orchestrator.py) · [节点](src/debate/graph_nodes.py) · [类型模型](src/debate/models.py) |
| 数据冲突或过期时如何控制分析？ | 记录行情与新闻来源、时间与诊断；关键身份或价格冲突阻断分析，覆盖缺口允许带范围说明的研究 | [证据采集](src/data/evidence_service.py) · [可用性评估](src/data/evidence.py) · [阻断](src/debate/evidence_gate.py) |
| 如何区分盘中状态与历史日线？ | 分离完成日线与临时盘中数据，实现 RAW 数据审计、公司行动与复权核验组件 | [K 线契约](src/data/kline_business.py) · [复权核验](src/data/kline_adjustment.py) |
| 长耗时研究如何恢复和追踪？ | 以 SQLite 保存政策研究任务，关联归档材料与引用，执行预算检查并保留失败状态 | [研究运行时](backend/policy_research.py) · [运行时测试](tests/test_backend/test_policy_research_runtime.py) |
| 如何避免语言模型承担金额运算？ | 将研究生成与 Decimal 单笔买入计算分离，以类型契约校验账户、费用和权限上下文 | [本金预览](backend/capital_preview.py) · [契约测试](tests/test_backend/test_policy_capital_contract.py) |
| 如何将系统交付给用户？ | 通过 FastAPI 与 Next.js 实现行情、图表、研究状态、失败诊断和任务恢复，并以 CI 验证前后端 | [API](backend/main.py) · [Web 应用](frontend/) · [CI 配置](.github/workflows/ci.yml) |
| 海外网络解析不了行情域名怎么办？ | 系统解析失败时才通过 HTTPS 向公共解析服务查询，按 TTL 缓存，丢弃私有地址，使用情况计入数据源健康统计 | [备用解析](src/utils/dns_fallback.py) · [测试](tests/test_utils/test_dns_fallback.py) |
| 模型调用失败如何说清原因？ | 区分余额不足、连接中断、响应超时与输出校验失败；连接中断在同一次调用内等待重试，失败任务不冒充研究结论 | [LLM 适配层](src/utils/llm.py) · [错误分类](src/utils/llm_errors.py) |
| 换一台机器还能跑出同样的结果吗？ | 依赖版本锁定，CI、Docker 与启动脚本使用同一份约束；一键脚本负责环境检查、安装、构建与启动 | [版本约束](constraints.txt) · [macOS 启动](start.command) · [Windows 启动](scripts/start.ps1) |
| 3D 界面如何兼顾可用性？ | 用 Three.js / React Three Fiber 按页面加载场景，数据与 2D 页面共用同一套接口和校验；不支持 WebGL 时退回 2D | [场景组件](frontend/components/three/) · [场景页面](frontend/app/3d/) |

## 评测与局限

**工程测试**：2026-12-16 本机复验，Python 3,095 项、前端 402 项通过（macOS / Python 3.13，不含慢速测试）。CI 在 Linux 上运行 Ruff、Pyright、Python 3.12/3.13 测试以及前端测试、类型检查和构建，结果见 [Actions](https://github.com/NoahLightryyy/litchi-head/actions)。

**目前还做不到的**：

- **没有证据表明它能提高收益。** 测试成绩只说明程序按设计运行；截至 2026-12-04，复盘只有 13 次独立判断，其中 3 次有方向可比，少于设定的 30 次最低样本。
- **没有证明多位 AI 优于单个模型。** 目前只做过一次六题的流程测试，不足以下结论。
- **大师之间的评分仍然集中。** 七位大师中，格雷厄姆与德鲁肯米勒通过了规则评测，其余五位尚未通过。
- **人工核验的政策证据只覆盖 3 个示例标的**（板块 BK0917、股票 688012、ETF 512480），其他标的会显示不可用。
- **依赖外部行情源**，对方故障时会显示上次保存的数据并注明时间，或提示失败。

<details>
<summary><b>大师人设评测怎么做的</b></summary>

**大师人设评测。** [评测模型与评分](src/agents/persona_eval.py)对每道题使用三种提示做对照：完整人设、去掉姓名只留规则、无人设，各重复 3 次。首轮 10 道巴菲特规则题显示无人设的模型同样能答对（90% 对 80%），题目缺少区分度，于是改用“分歧题”：同一情景下两位大师按各自规则应得出不同方向。巴菲特与格雷厄姆的 4 个应分歧情景中，完整人设与只留规则均为 4/4 分歧且两人都答对，无人设为 1/4。只留规则与完整人设表现一致，说明起作用的是带出处的决策规则，而不是大师的姓名。评测已推广到七位大师，格雷厄姆与德鲁肯米勒过线，其余五位尚未过线。

题库目前为 42 道自编题、14 个情景，[题目](data/persona_rule_cases/)与[规则](data/persona_rules/)均在仓库中。评测衡量的是“是否按规则行事”，不涉及投资收益。

</details>

## 近期更新

- **2026-12-16 3D 界面合入主线。** 首页、市场总览、行业星系、个股、ETF、K 线、产业链、大师圆桌、漏斗等页面都有 3D 场景，默认以 3D 打开；点右上角「2D」可随时切回原来的布局，设备不支持 WebGL 时自动使用 2D。
- **2026-12-16 数据源断开时的显示。** 东方财富不可用时，板块详情改为显示上次保存的数据，并写明保存时间、不是实时行情；从未成功读取过的板块仍提示失败。公司档案在部分网络解析不了新浪域名时也能读取。
- **2026-12-13 英文界面。** 全站可切换英文；新闻标题等动态中文内容由机器翻译，并标注 MT，以中文原文为准。

<details>
<summary><b>更早的更新</b></summary>

- **2026-12-11 每日优选邮件。** 在「设置」页添加试用者的邮箱，对方确认后，每个工作日单独收到一封漏斗研究候选邮件，带免责说明和退订方式，不含个人的证伪笔记；当天筛选没有成功完成时不发送。详见下文「每日漏斗与证伪提醒」。
- **2026-12-10 漏斗与证伪修正。** 送转或分红后，「股价下跌 20%」先按前复权折算记录价再比，不再误报；融资明细缺一个交易所时不再缓存；收盘前不计入当天未走完的 K 线；股票不在财报表里时明确提示无法判断。
- **2026-12-09 全市场漏斗、证伪提醒与每日推送（已合并，仅后端）。** 新增全市场财报漏斗（三年年报 + 最新季报 + 现金流 + 负债 + 流动性，再按基本面/估值/活跃度/资金四项打分，输出前 10 个研究候选）、写下“什么情况说明我看错了”的证伪笔记与自动检查，以及可选的工作日定时推送和 n8n 工作流。漏斗结果可在 3D「全市场漏斗」查看；证伪笔记目前通过接口使用。
- **2026-12-04 复盘改为固定观察期并对比沪深300。** 每条研究记录按 5、20、60 个交易日观察涨跌，并减去同期沪深300 得到相对表现；复盘页新增整体成绩（同一股票同一天只算一次，看多跑赢、看跌跑输记为同向）。12-09 起 ETF 辩论也纳入复盘，按场内价格计算。目前只有 13 次独立判断、3 次有方向可比，远少于 30 次的最低样本，页面会标明只能看趋势。
- **2026-11-26 大师决策规则（12-02 已合并）。** 为七位大师整理了带出处的决策规则，并建立了一套评测：用反事实题和虚构公司题检查规则是否被执行、大师之间是否有区别。巴菲特、格雷厄姆、德鲁肯米勒的规则已通过开关接入辩论。真实辩论中大师的评分仍然集中，这一点尚未解决；后续方案（分项打分加大师权重）已有代码，只在自编的情景题上验证过，尚未接入辩论。
- **2026-11-17 合并与海外可用性。** 此前只在本地预览的 `codex/market-availability` 已合入，仓库回到单一主线。系统 DNS 解析不了行情域名时（海外网络常见）自动改用备用解析；ETF 目录在来源自报总数与实际条数小幅不符时不再整体拒绝，改为接受并在搜索结果上方披露；模型服务连接中断时先等待重试，仍失败则写明是断网而不是笼统的请求失败。
- **2026-11-16 收尾。** 依赖版本锁定到 `constraints.txt`，新增 macOS / Windows 一键启动与停止脚本，辩论编排器拆分为五个模块。
- **2026-11-04。** 模型余额不足与市场证据不足分开显示，全部流派失败的任务不再给出方向共识或计入复盘；ETF 日线包含来源已提供的当日数据；ETF 搜索支持主题与管理人任意顺序组合；普通股票研究接入前复权指标与成交量对比。
- **2026-10-27。** 行情研究统一为一个有效来源即可使用；自选一键关注与通俗提醒；政策新闻综合解读；技术指标复用备用日线；复盘自动更新历史收盘变化；个股报价与分时在部分来源故障时恢复显示。

</details>

## 仓库导航

| 目录 | 内容 |
|---|---|
| [src/](src/) | 数据、Agent、辩论、记忆、风控和回测 |
| [backend/](backend/) | FastAPI 服务 |
| [frontend/](frontend/) | Next.js 网页，3D 场景在 [components/three/](frontend/components/three/) |
| [tests/](tests/) | 契约、单元与集成测试 |
| [data/persona_rules/](data/persona_rules/) · [data/dimension_scoring/](data/dimension_scoring/) | 大师决策规则与分项打分配置 |

开发过程中使用 AI 辅助编码与文档整理。设计文档、决策记录和工作日志保存在单独的私有仓库。Git 校验的会话恢复见 `scripts/session_state.py`：以 Git 为准，会话快照只是校验后的缓存。

## 许可证

[GNU AGPL v3](LICENSE)
