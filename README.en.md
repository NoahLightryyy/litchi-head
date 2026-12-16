# Litchi Head

**A multi-agent research platform for Chinese A-share markets, connecting market data, evidence validation and peer review in a traceable workflow.**

[中文](README.md) · [CI](https://github.com/NoahLightryyy/litchi-head/actions)

Python · LangGraph · Pydantic · FastAPI · Next.js · TypeScript · Three.js

[![3D home: market overview, sector galaxy, market funnel and other modules on a rotating disc](assets/screenshots/3d-hub.jpg)](assets/screenshots/3d-hub.jpg)

## Overview

Litchi Head is a locally runnable, full-stack AI research system. Users can explore markets, sectors, stocks and ETFs, inspect prices and financial data, trace policy evidence, and obtain structured research through specialized agents, peer review and risk assessment.

The central engineering question is: **How can multi-agent analysis depend on inspectable evidence while remaining understandable when data is incomplete, services fail or tasks are interrupted?** The implementation connects data provenance, typed contracts, task state and model output within one workflow.

Delivered components include a LangGraph orchestration engine, cross-source data validation, recoverable research tasks, a web application and automated validation. A local re-verification on December 16, 2026 recorded **3,095 passing Python tests and 402 passing frontend tests** (macOS, Python 3.13, excluding tests marked slow). For CI results, refer to the [Actions page](https://github.com/NoahLightryyy/litchi-head/actions).

## Recent changes

- **December 16, 2026 — 3D interface merged.** The home page, market overview, sector galaxy, stocks, ETFs, candlestick charts, industry chains, the masters' round table and the market funnel all have 3D scenes, and the app opens in 3D by default. The "2D" button at the top right switches back at any time, and devices without WebGL get the 2D layout automatically.
- **December 16, 2026 — display during source outages.** When Eastmoney is unavailable, sector pages show the last saved data with the time it was saved and a note that it is not live. Sectors never read successfully still report a failure.
- **December 13, 2026 — English interface.** The whole site can be switched to English. Dynamic Chinese content such as news headlines is machine-translated and marked MT; the Chinese original prevails.
- **December 4–11, 2026.** A market-wide financial-statement funnel, falsification notes, and an optional weekday email digest; retrospectives now use fixed 5/20/60-day horizons compared with the CSI 300.
- **November 26, 2026 — decision rules for the masters (merged December 2).** Each of the seven masters now has a sourced set of decision rules, with an evaluation that uses counterfactual and fictional-company cases to check whether the rules are followed and whether masters differ from one another. The rules for Buffett, Graham and Druckenmiller are switched into the debate. Scores in live debates are still tightly clustered; that is unresolved. The follow-up (per-dimension scoring with per-master weights) is implemented and has only been checked against hand-written scenarios; it is not wired into the debate.
- **November 17, 2026 — merge and overseas availability.** The `codex/market-availability` line, previously a local preview only, is merged, so the repository has a single mainline again. When the system resolver cannot resolve market-data hosts (common on overseas networks), the backend falls back to DNS over HTTPS. The ETF catalog is no longer rejected outright when the source's reported count differs slightly from the listed entries; it is accepted and the difference is disclosed above search results. When the model service is unreachable, the call waits and retries, and a remaining failure is reported as a network outage instead of a generic request failure.
- **November 16, 2026 — stabilization.** Dependencies pinned in `constraints.txt`, one-click start and stop scripts for macOS and Windows, and the debate orchestrator split into five modules.
- **November 4, 2026.** Insufficient model balance is shown separately from insufficient market evidence, and runs where every school failed no longer produce a consensus or a review record; ETF daily bars include the current day when the source provides it; ETF search matches theme and manager in any order; stock research adds adjusted-price indicators and volume comparison.
- **October 27, 2026.** Research accepts a single valid quote source; one-click watchlist with plain-language reminders; consolidated policy and news interpretation; technical indicators reuse the fallback daily bars; reviews update historical closing changes automatically; stock quotes and intraday charts recover when some sources fail.

Earlier changes are in the commit history.

## Interface preview

### 3D interface

Screenshots from the locally running application on December 16, 2026, in the Chinese interface. Red means up and green means down, as is usual in mainland China.

| Sector galaxy: larger planets have larger fund flows | Market overview: three indices, top gainers and losers |
|---|---|
| [![Sector galaxy with one planet per sector](assets/screenshots/3d-galaxy.jpg)](assets/screenshots/3d-galaxy.jpg) | [![3D market overview with index towers](assets/screenshots/3d-market.jpg)](assets/screenshots/3d-market.jpg) |
| **Candlestick hall: moving averages, MACD, KDJ, RSI and signals** | **Industry chain: source-backed map (semiconductor equipment)** |
| [![Hengrui daily candles and indicators in 3D](assets/screenshots/3d-kline.jpg)](assets/screenshots/3d-kline.jpg) | [![Semiconductor equipment chain in 3D](assets/screenshots/3d-chain.jpg)](assets/screenshots/3d-chain.jpg) |

**Stock world · quotes, financials, fund flows, news and policy around one stock**

[![Hengrui's 3D stock world](assets/screenshots/3d-stock.jpg)](assets/screenshots/3d-stock.jpg)

### 2D interface

Screenshots from the locally running application on October 22, 2026, showing market discovery, stock charts and topic-based news browsing. Source timestamps and historical-data labels remain visible. Detailed diagnostics are collapsed by default and accessible through disclosure controls or the header status link.

**Market overview · Cross-source indices and sector rankings**

![Market overview with three indices and sector fund-flow rankings](assets/screenshots/market-overview.jpg)

| Stock candles and moving averages | News topics and source traceability |
|---|---|
| [![Hengrui historical daily candles and moving averages](assets/screenshots/stock-chart.jpg)](assets/screenshots/stock-chart.jpg) | [![News word cloud and semiconductor stories](assets/screenshots/news-topics.jpg)](assets/screenshots/news-topics.jpg) |

Click an image to view it at full size. The screenshots show the Chinese interface.

## User workflow

1. **Find a research subject:** explore markets and sectors, search stocks or ETFs, and inspect quotes, charts, financial indicators and source timestamps.
2. **Inspect the evidence:** review policy materials, citations and industry relationships. Source-backed maps and AI drafts labeled as unverified inference are presented separately.
3. **Run multi-perspective analysis:** once evidence gates pass, initiate analysts, strategy perspectives, peer review, independent assessment and aggregation.
4. **Review and follow up:** inspect structured findings and risk information, restore debate status when revisiting a page, and retain research and action records for reflection.

Stock, sector and ETF pages provide research entry points. `/policy` and `/capital` provide historical-policy and hypothetical-capital demonstrations. Capital previews use deterministic calculations and show whether account, fee and other required inputs are available.

## Engineering contributions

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

## Architecture

```text
Market / news / financial data / policy materials
                       ↓
Adapters → provenance and freshness checks → typed evidence
                       ↓
Evidence gate → analysts → strategy perspectives → peer review
                       ↓
Independent assessment / aggregation → risk / planning → human review
                       ↓
Research records / reflection / trust statistics

FastAPI API ←→ Next.js web interface
```

Evidence validity, research generation and trade readiness are modeled separately, allowing the interface to expose errors and missing inputs. All model calls use a shared [LLM adapter](src/utils/llm.py). The current default is `deepseek-v4-pro` with thinking disabled, governed by `DEFAULT_MODEL`.

## Validation and research evaluation

**Engineering validation.** The October 22, 2026 integration snapshot recorded 2,451 passing Python tests, 7 skipped and 19 deselected; 160 frontend tests and the production build passed. CI includes Ruff, Pyright, Python 3.12/3.13 tests and coverage checks, plus frontend tests, type checking and builds. These snapshot-specific results can be checked against the [CI run](https://github.com/NoahLightryyy/litchi-head/actions/runs/39772044194).


Re-verified on November 17, 2026 after merging `codex/market-availability`, with dependencies pinned by `constraints.txt` (Linux, Python 3.12): Ruff and Pyright pass, 2,827 Python tests pass with 8 skipped, and 331 frontend tests pass.

**Research evaluation.** The repository implements [E0 offline sampling, execution and result storage](src/backtest/e0/) and has been run through a six-case research smoke test. The smoke test checks the research workflow; its small sample and unequal call budgets do not establish an advantage over a single-model baseline. Further comparisons are designed around a baseline and shadow validation.

**Persona evaluation (development branch).** The [evaluation models and scoring](src/agents/persona_eval.py) compare three prompts on every case: full persona, rules with the name removed, and no persona, three runs each. A first round of 10 Buffett rule cases showed that the model answered just as well without a persona (90% against 80%), so the cases did not discriminate. The suite was rebuilt around divergence cases, where two masters should reach different directions on the same scenario under their own rules. On the 4 scenarios where Buffett and Graham should diverge, both the full persona and the rules-only prompt diverged on 4/4 with both answers correct, against 1/4 without a persona. Rules-only matched the full persona, which indicates that the sourced decision rules carry the effect, not the master's name. The evaluation now covers seven masters; Graham and Druckenmiller pass, and the other five do not yet.

The suite currently has 42 self-authored cases over 14 scenarios; the [cases](data/persona_rule_cases/) and [rules](data/persona_rules/) are in the repository. It measures whether a master follows its rules and says nothing about investment returns. The gap between the evaluation and live debates is described under Recent changes.

**Scope.** The system supports research and human review. Its trading module provides plans and position calculations without live brokerage execution. Complete production provenance, continuous shadow evaluation and confidence calibration against real outcomes remain ongoing; test results do not establish investment returns. AI industry drafts are explicitly unverified inferences, not evidence of actual company relationships. Hand-verified policy evidence packages currently cover three sample subjects only (sector BK0917, stock 688012, ETF 512480); for every other subject the verified-evidence and deep-research panel states that it is unavailable.

## Run locally

Requires Python 3.12+. Node.js 24 and pnpm 10.33.0 match the frontend CI environment. Live AI research requires DeepSeek credentials and access to upstream data services. A fresh deployment needs time to accumulate news coverage; unavailable critical sources produce explicit debate-blocking diagnostics. Automatic AI drafts may incur provider charges; successful results are cached.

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

**One-click start (recommended for daily use).** Double-click `start.command` on macOS or `start.bat` on Windows. The launcher checks Python/Node, installs dependencies on first run (pinned by `constraints.txt`), builds the frontend, starts both services and opens the browser; on failure it prints the cause and the log location. To stop the services, double-click `stop.command` on macOS or `stop.bat` on Windows.

On overseas networks there is no need to change the system DNS: the backend enables a DNS fallback at startup that only steps in when the system resolver fails; set `LITCHI_DNS_FALLBACK=0` to disable it. Connections from abroad to mainland data sources can still be slow or time out occasionally.

For development, start two terminals from the repository root:

```bash
# Terminal 1, with the Python environment activated
python -m uvicorn backend.main:app --reload --port 8000

# Terminal 2
pnpm --dir frontend dev
```

Open the [web app](http://localhost:3000) or [OpenAPI documentation](http://localhost:8000/docs). Navigate from the market view to a sector and stock, inspect source timestamps, then initiate research using the page controls. If evidence gates block analysis, inspect the diagnostics.

## Validation

```bash
python scripts/check.py          # Static checks and change-selected tests
python scripts/check.py --full   # Full non-slow subset
pnpm --dir frontend test
pnpm --dir frontend type-check
pnpm --dir frontend build
```

Live model calls incur provider charges. Isolated tests do not replace live quality evaluation. See `.env.example` for configuration variables.

## Repository guide

- [src/](src/): data, agents, debate, memory, risk and backtesting.
- [backend/](backend/) / [frontend/](frontend/): API service and web application.
- [tests/](tests/): unit, contract and integration tests.
- [data/persona_rules/](data/persona_rules/) / [data/dimension_scoring/](data/dimension_scoring/): decision rules for the masters and the per-dimension scoring configuration.

Development uses AI-assisted coding and documentation. Technical claims should be checked against code, tests and experiment records.

Design documents, architecture decision records, learning notes, the roadmap and work logs are kept in a separate private repository and are not distributed with this one.

Session recovery uses Git/worktree evidence as the source of truth; snapshots are validated caches (`scripts/session_state.py`).

## License

[GNU AGPL v3](LICENSE)
