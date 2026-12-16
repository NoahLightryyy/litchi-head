<div align="center">

<h1>Litchi Head</h1>

<p><strong>Explore Chinese A-share markets in 3D, with AI analysts that have to show their evidence</strong></p>

<p>
  <a href="README.md"><img alt="简体中文" src="https://img.shields.io/badge/%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-E8E8E8?style=for-the-badge"></a>
  <a href="README.en.md"><img alt="English" src="https://img.shields.io/badge/English-2B2B2B?style=for-the-badge"></a>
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

<p><a href="#features">Features</a> · <a href="#interface">Interface</a> · <a href="#quick-start">Quick start</a> · <a href="#how-it-works">How it works</a> · <a href="#engineering">Engineering</a> · <a href="#evaluation-and-limits">Evaluation and limits</a></p>

<a href="assets/screenshots/3d-hub-en.jpg"><img alt="3D home: market overview, industry galaxy, market funnel and other modules on a rotating disc" src="assets/screenshots/3d-hub-en.jpg" width="100%"></a>

<sub>The 3D home page: turn the disc to pick a module, then step inside</sub>

</div>

Litchi Head is a research platform for Chinese A-share markets that runs on your own computer. Start from the market, a sector, a stock or an ETF and look through prices, financials, news and policy. When you want a deeper view, several AI analysts give separate opinions and review each other, followed by an independent assessment and a risk review.

It focuses on one question: **what is the AI's conclusion based on, and does it make things up when data is missing?** Data carries its source and time. When key data conflicts, the analysis stops and says why instead of producing a conclusion anyway.

> [!IMPORTANT]
> This project supports research. It is not investment advice and does not place orders with a broker.

## Features

| | |
|---|---|
| **Read the market** | Three major indices, sector fund flows, top gainers and losers. Each industry is a planet; click one to see its stocks |
| **Look up stocks and ETFs** | Charts and indicators, financials, fund flows, announcements, news and related policy in one scene |
| **Run an AI discussion** | Analysts and investment schools judge separately, review each other, and an independent assessment sums up. Progress is restored if you leave the page |
| **Screen for candidates** | Filter the whole market on three years of annual reports, cash flow, debt and liquidity, then score it down to 10 research candidates |
| **Test your own judgment** | Write down what would prove you wrong and have it checked against the latest reports and closing prices. Past research is compared with the CSI 300 |
| **Chinese or English, 3D or 2D** | The whole interface switches to English. It opens in 3D; the "2D" button at the top right returns to the classic layout |

## Interface

Screenshots of the English interface running locally on December 16, 2026. Red means up and green means down, as is usual in mainland China. Company names and some source material stay in Chinese; "MT" marks machine translation. Click an image to view it at full size.

| Industry galaxy: larger planets have larger fund flows | Market overview: indices, top gainers and losers |
|---|---|
| [![Industry galaxy with one planet per industry](assets/screenshots/3d-galaxy-en.jpg)](assets/screenshots/3d-galaxy-en.jpg) | [![3D market overview with index towers](assets/screenshots/3d-market-en.jpg)](assets/screenshots/3d-market-en.jpg) |
| **K-line hall: moving averages, MACD, KDJ, RSI and signals** | **Industry chain: source-backed map (semiconductor equipment)** |
| [![Hengrui daily candles and indicators in 3D](assets/screenshots/3d-kline-en.jpg)](assets/screenshots/3d-kline-en.jpg) | [![Semiconductor equipment chain in 3D](assets/screenshots/3d-chain-en.jpg)](assets/screenshots/3d-chain-en.jpg) |

**Stock world**: quotes, financials, fund flows, news and policy around one stock

[![3D stock world for Hengrui Pharmaceuticals](assets/screenshots/3d-stock-en.jpg)](assets/screenshots/3d-stock-en.jpg)

<details>
<summary><b>See the 2D interface</b> (October 22, 2026, in Chinese)</summary>

[![2D market overview with three indices and sector fund-flow rankings](assets/screenshots/market-overview.jpg)](assets/screenshots/market-overview.jpg)

| Stock candles and moving averages | News topics and sources |
|---|---|
| [![Hengrui historical daily candles and moving averages](assets/screenshots/stock-chart.jpg)](assets/screenshots/stock-chart.jpg) | [![News word cloud and semiconductor stories](assets/screenshots/news-topics.jpg)](assets/screenshots/news-topics.jpg) |

</details>

## Quick start

**Install first**: Python 3.12+, Node.js 20+ (24 recommended) and pnpm 10.33.0 (`npm install -g pnpm@10.33.0`).

1. Get the code:

   ```bash
   git clone https://github.com/NoahLightryyy/litchi-head.git
   ```

2. Open the `litchi-head` folder and double-click `start.command` on macOS or `start.bat` on Windows. The first run installs dependencies and builds the app, which takes a few minutes, then opens your browser.

3. For AI research, open a terminal in the `litchi-head` folder and store a DeepSeek key. It goes into the system credential manager, not into a file:

   ```bash
   .venv/bin/python scripts/store-api-keys.py --set DEEPSEEK_API_KEY
   ```

   On Windows, use `.venv\Scripts\python` instead of `.venv/bin/python`. Restart the app afterwards.

Quotes and charts work without a key. AI research incurs model charges. To stop the app, double-click `stop.command` on macOS or `stop.bat` on Windows. The launchers print their messages in Chinese.

<details>
<summary><b>Manual installation and development mode</b></summary>

```bash
git clone https://github.com/NoahLightryyy/litchi-head.git
cd litchi-head
python -m venv .venv
source .venv/bin/activate  # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -e ".[dev]" -c constraints.txt
cp .env.example .env      # PowerShell: Copy-Item .env.example .env

# Store credentials interactively in the OS credential manager.
python scripts/store-api-keys.py --set DEEPSEEK_API_KEY

corepack enable
corepack prepare pnpm@10.33.0 --activate
pnpm --dir frontend install --frozen-lockfile
```

Start two terminals from the repository root:

```bash
# Terminal 1, with the Python environment activated
python -m uvicorn backend.main:app --reload --port 8000

# Terminal 2
pnpm --dir frontend dev
```

Open the [web app](http://localhost:3000) or the [OpenAPI documentation](http://localhost:8000/docs). A fresh deployment needs time to accumulate news. When a critical source is unavailable, the AI discussion shows why it was blocked.

Checks before committing:

```bash
python scripts/check.py          # Static checks and change-selected tests
python scripts/check.py --full   # Full non-slow subset
pnpm --dir frontend test
pnpm --dir frontend type-check
pnpm --dir frontend build
```

See `.env.example` for configuration variables.

</details>

<details>
<summary><b>Using it outside mainland China</b></summary>

There is no need to change the system DNS: the backend enables a DNS fallback at startup that only steps in when the system resolver fails; set `LITCHI_DNS_FALLBACK=0` to disable it. Connections from abroad to mainland data sources can still be slow or time out occasionally.

</details>

<details>
<summary><b>Market funnel, falsification notes and daily email (optional)</b></summary>

These features only call public data sources and do not use paid models.

- **Market funnel.** `POST /api/funnel/refresh` starts a background screening and `GET /api/funnel/latest` returns the result. The first run downloads financial statements for the whole market and takes about 5–10 minutes; later runs use a disk cache. Thresholds and weights are in [config/market_funnel.yaml](config/market_funnel.yaml). The results are research candidates, not a buy list.
- **Falsification notes.** `POST /api/falsification/notes` records why you bought and what would prove you wrong, such as falling revenue, weaker margins or cash flow, losses, or a 20% drop below the recorded price. `POST /api/falsification/check` checks each condition against the latest reports and closing price. Missing data never counts as triggered and is listed in `warnings`.
- **Daily digest.** With `LITCHI_DAILY_DIGEST=1` in `.env`, the backend runs both at 18:00 on weekdays (`LITCHI_DAILY_DIGEST_TIME` changes the time). Read the result at `GET /api/daily-digest/latest/html`. For email, also set `LITCHI_SMTP_HOST`, `LITCHI_SMTP_USER` and `LITCHI_DIGEST_TO`, then store the password with `python scripts/store-api-keys.py --set LITCHI_SMTP_PASSWORD`. An [n8n workflow](scripts/n8n/litchi-daily-digest.json) is available as an alternative.
- **Daily picks for trial users.** Add addresses on the Settings page. Recipients must confirm first, and each gets a separate email with a disclaimer and a way to unsubscribe. Your falsification notes are never included. Sending stock lists to other people may raise compliance issues, so keep this to family and friends.

</details>

## How it works

```mermaid
flowchart LR
    A["Quotes · news<br/>financials · policy"] --> B["Check source<br/>and time"]
    B --> C{"Enough evidence?"}
    C -- "Missing or conflicting" --> X["Stop and say why"]
    C -- "Yes" --> D["Analysts and<br/>investment schools"]
    D --> E["Peer review"]
    E --> F["Independent<br/>assessment"]
    F --> G["Risk and planning"]
    G --> H["Human review"]
    H --> I["Records and<br/>retrospectives"]
```

- **Data.** Any one valid quote source is enough, and several back each other up. Conflicting identities or prices block the analysis; partial coverage is stated.
- **Inference is kept apart from fact.** Industry maps backed by sources and drafts inferred by AI are shown separately, and drafts are labeled unverified.
- **Models do not calculate money.** Capital and position figures use deterministic calculations.
- **Model.** All calls go through one [LLM adapter](src/utils/llm.py). The current default is `deepseek-v4-pro` with thinking disabled.

## Engineering

| Engineering question | Implementation | Entry point |
|---|---|---|
| How can multiple roles share a consistent structure? | LangGraph coordinates analysis, peer review, independent assessment and risk review; Pydantic validates data across module boundaries | [Orchestrator](src/debate/orchestrator.py) · [Nodes](src/debate/graph_nodes.py) · [Models](src/debate/models.py) |
| What happens when evidence conflicts or expires? | Cross-source market/news checks retain provenance, timestamps and diagnostics; missing critical evidence blocks formal debate before model calls | [Evidence collection](src/data/evidence_service.py) · [usability assessment](src/data/evidence.py) · [blocking](src/debate/evidence_gate.py) |
| How are intraday states separated from historical bars? | Separate completed daily bars from provisional intraday data, with components for RAW-data auditing, corporate actions and adjustment verification | [Price-data contracts](src/data/kline_business.py) · [Adjustments](src/data/kline_adjustment.py) |
| How can long-running research recover? | SQLite-backed policy research tasks link archived evidence and citations, enforce budget checks and preserve explicit failure states | [Research runtime](backend/policy_research.py) · [Runtime tests](tests/test_backend/test_policy_research_runtime.py) |
| How are monetary calculations kept out of language-model output? | Research generation is separate from Decimal-based single-buy calculations; typed contracts validate account, fee and permission context | [Capital preview](backend/capital_preview.py) · [Contract tests](tests/test_backend/test_policy_capital_contract.py) |
| How is the system delivered to users? | FastAPI and Next.js expose market data, charts, research status, failure diagnostics and task recovery, with CI across both stacks | [API](backend/main.py) · [Web app](frontend/) · [CI configuration](.github/workflows/ci.yml) |
| What if an overseas network cannot resolve market-data hosts? | Only after the system resolver fails, A records are fetched over HTTPS from public resolvers, cached by TTL, filtered for private addresses and counted in the data-source health statistics | [DNS fallback](src/utils/dns_fallback.py) · [Tests](tests/test_utils/test_dns_fallback.py) |
| How are model-call failures explained? | Insufficient balance, connection outage, response timeout and output-validation failure are distinguished; connection outages are retried within the same call, and failed runs never pass as research conclusions | [LLM adapter](src/utils/llm.py) · [Error classification](src/utils/llm_errors.py) |
| Does it behave the same on another machine? | Dependency versions are pinned and shared by CI, Docker and the launchers; one-click scripts check the environment, install, build and start | [Constraints](constraints.txt) · [macOS launcher](start.command) · [Windows launcher](scripts/start.ps1) |
| How does the 3D interface stay usable? | Three.js / React Three Fiber scenes load per page and share the same APIs and validation as the 2D pages; devices without WebGL fall back to 2D | [Scene components](frontend/components/three/) · [Scene pages](frontend/app/3d/) |

## Evaluation and limits

**Tests.** A local run on December 16, 2026 passed 3,095 Python tests and 402 frontend tests (macOS, Python 3.13, excluding slow tests). CI on Linux runs Ruff, Pyright, Python 3.12/3.13 tests, and frontend tests, type checks and builds; see [Actions](https://github.com/NoahLightryyy/litchi-head/actions).

**What it cannot do yet:**

- **There is no evidence that it improves returns.** Passing tests only show that the program works as designed. As of December 4, 2026, retrospectives covered 13 independent judgments, 3 of them with a comparable direction, below the set minimum of 30.
- **It has not been shown that several AI analysts beat a single model.** Only one six-case test of the workflow has been run, which is too small to conclude anything.
- **The masters' scores are still tightly clustered.** Of the seven masters, Graham and Druckenmiller pass the rule evaluation; the other five do not yet.
- **Hand-verified policy evidence covers three sample subjects only** (sector BK0917, stock 688012, ETF 512480). Others show it as unavailable.
- **It depends on outside market data sources.** During an outage it shows the last saved data with its time, or reports a failure.

<details>
<summary><b>How the masters are evaluated</b></summary>

**Persona evaluation.** The [evaluation models and scoring](src/agents/persona_eval.py) compare three prompts on every case: full persona, rules with the name removed, and no persona, three runs each. A first round of 10 Buffett rule cases showed that the model answered just as well without a persona (90% against 80%), so the cases did not discriminate. The suite was rebuilt around divergence cases, where two masters should reach different directions on the same scenario under their own rules. On the 4 scenarios where Buffett and Graham should diverge, both the full persona and the rules-only prompt diverged on 4/4 with both answers correct, against 1/4 without a persona. Rules-only matched the full persona, which indicates that the sourced decision rules carry the effect, not the master's name. The evaluation now covers seven masters; Graham and Druckenmiller pass, and the other five do not yet.

The suite currently has 42 self-authored cases over 14 scenarios; the [cases](data/persona_rule_cases/) and [rules](data/persona_rules/) are in the repository. It measures whether a master follows its rules and says nothing about investment returns.

</details>

## Recent changes

- **December 16, 2026 — 3D interface merged.** The home page, market overview, sector galaxy, stocks, ETFs, candlestick charts, industry chains, the masters' round table and the market funnel all have 3D scenes, and the app opens in 3D by default. The "2D" button at the top right switches back at any time, and devices without WebGL get the 2D layout automatically.
- **December 16, 2026 — display during source outages.** When Eastmoney is unavailable, sector pages show the last saved data with the time it was saved and a note that it is not live. Sectors never read successfully still report a failure.
- **December 13, 2026 — English interface.** The whole site can be switched to English. Dynamic Chinese content such as news headlines is machine-translated and marked MT; the Chinese original prevails.

<details>
<summary><b>Earlier changes</b></summary>

- **December 4–11, 2026.** A market-wide financial-statement funnel, falsification notes, and an optional weekday email digest; retrospectives now use fixed 5/20/60-day horizons compared with the CSI 300.
- **November 26, 2026 — decision rules for the masters (merged December 2).** Each of the seven masters now has a sourced set of decision rules, with an evaluation that uses counterfactual and fictional-company cases to check whether the rules are followed and whether masters differ from one another. The rules for Buffett, Graham and Druckenmiller are switched into the debate. Scores in live debates are still tightly clustered; that is unresolved. The follow-up (per-dimension scoring with per-master weights) is implemented and has only been checked against hand-written scenarios; it is not wired into the debate.
- **November 17, 2026 — merge and overseas availability.** The `codex/market-availability` line, previously a local preview only, is merged, so the repository has a single mainline again. When the system resolver cannot resolve market-data hosts (common on overseas networks), the backend falls back to DNS over HTTPS. The ETF catalog is no longer rejected outright when the source's reported count differs slightly from the listed entries; it is accepted and the difference is disclosed above search results. When the model service is unreachable, the call waits and retries, and a remaining failure is reported as a network outage instead of a generic request failure.
- **November 16, 2026 — stabilization.** Dependencies pinned in `constraints.txt`, one-click start and stop scripts for macOS and Windows, and the debate orchestrator split into five modules.
- **November 4, 2026.** Insufficient model balance is shown separately from insufficient market evidence, and runs where every school failed no longer produce a consensus or a review record; ETF daily bars include the current day when the source provides it; ETF search matches theme and manager in any order; stock research adds adjusted-price indicators and volume comparison.
- **October 27, 2026.** Research accepts a single valid quote source; one-click watchlist with plain-language reminders; consolidated policy and news interpretation; technical indicators reuse the fallback daily bars; reviews update historical closing changes automatically; stock quotes and intraday charts recover when some sources fail.

</details>

## Repository guide

| Directory | Contents |
|---|---|
| [src/](src/) | Data, agents, debate, memory, risk and backtesting |
| [backend/](backend/) | FastAPI service |
| [frontend/](frontend/) | Next.js web app, with 3D scenes in [components/three/](frontend/components/three/) |
| [tests/](tests/) | Contract, unit and integration tests |
| [data/persona_rules/](data/persona_rules/) · [data/dimension_scoring/](data/dimension_scoring/) | Decision rules for the masters and per-dimension scoring |

Development uses AI-assisted coding and documentation. Design documents, decision records and work logs are kept in a separate private repository. Session recovery (`scripts/session_state.py`) treats Git as the source of truth; snapshots are validated caches.

## License

[GNU AGPL v3](LICENSE)
