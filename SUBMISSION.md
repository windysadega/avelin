# SUBMISSION — pre-drafted Superteam Earn fields (AI Agents track)

Submit at: https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data
Deadline: **15 Dec 2026, 23:59:59 UTC**. Listing is HUMAN_ONLY — submit from the user's Earn account.
Drafted 2 Dec 2026; fill the bracketed bits at submit time.

## 1. Public GitHub repository (link, required)

`[https://github.com/<user>/avelin — after pushing this repo to a public GitHub repo]`

## 2. Demo video, up to 3 minutes (link, required)

`[<YouTube/Loom/X link — recorded by the user>]`

Suggested 3-minute script:
- 0:00–0:25 — The problem: long-tail Solana tokens, pools minutes old, rugs; a human can't watch hundreds of pools.
- 0:25–1:10 — Run `npm run agent` live; show pools fetched and decisions printed; open the Markdown report and read one BUY-WATCH and one AVOID with their reasons and flags.
- 1:10–1:50 — Open the dashboard; show scores, component bars, watchlist; explain BUY-WATCH/WATCH/AVOID/EXIT and the risk flags.
- 1:50–2:30 — Show a second cycle / the sample report: watchlist persistence and how an EXIT would fire; show the report's SHA-256 digest and explain devnet memo anchoring.
- 2:30–3:00 — Close: CoinGecko API is the data core (endpoints on screen), agent never trades, every number traceable. "Data by CoinGecko API."

## 3. Project name and one-line pitch (required)

**Avelin** — An AI agent that monitors long-tail Solana tokens on live CoinGecko data and issues explainable BUY-WATCH / WATCH / AVOID / EXIT signals, with every reason tied to a real number.

## 4. What role does Coingecko API play in your project? (required)

CoinGecko API is Avelin's only market-data source and the core of the product. Every cycle the agent pulls Solana onchain data from the CoinGecko API — trending and new pools (`/onchain/networks/solana/trending_pools`, `/new_pools`), and with an API key also token info and pool OHLCV (`/onchain/networks/solana/tokens/{mint}`, `/pools/{pool}/ohlcv/hour`). Prices, 5m–24h price changes, per-window volumes, buy/sell transaction counts, unique traders, liquidity (reserve), FDV and pool age from those responses feed a scoring engine (momentum, liquidity, volume health, risk flags) whose every output reason quotes the CoinGecko figure behind it. No other market data API is used. The client supports keyless, Demo-key and Pro-key (Analyst) modes, chosen from env vars; keys are never committed.

## 5. How does your project use Solana? (required)

Two ways. (1) Solana onchain data is the product's subject: every candidate Avelin scores is a real Solana token identified by its mint address, trading in a real Solana pool (Raydium, PumpSwap, Meteora, Orca), sourced from CoinGecko's Solana onchain endpoints; the watchlist, signals and reports are all keyed by Solana mints and pool addresses. (2) Tamper-evident anchoring on Solana devnet: each report is hashed (SHA-256) and the digest is written to Solana devnet in a Memo-program transaction signed by the agent's own keypair (`src/solanaMemo.js`, zero dependencies, devnet-only by construction), so the agent's decision history is publicly provable and can't be rewritten after the fact.

## 6. Team members' X handles (required)

`[<user to fill — e.g. @handle>]`

## 7. Any feedback on building with Coingecko API? (optional)

The onchain pool endpoints are a pleasure to build agents on: one response carries price changes, volumes, transaction splits and liquidity across six time windows, which is exactly the shape a scoring engine wants. Two frictions worth noting: keyless access to the pool-list endpoints intermittently returns 401 under rate pressure (we built backoff/retry around it), and token-info/OHLCV endpoints are key-gated, so the free Analyst key makes a real difference to what an agent can verify. A `Retry-After` header on 429s would help agent loops pace themselves.

## Pre-submit checklist

- [ ] Repo public on GitHub, README renders, `docs/` screenshots added (2–4)
- [ ] Demo video uploaded, public link, ≤ 3 min
- [ ] Tally claim done by 12 Dec 23:59 UTC; Analyst key in local `.env` only (never in repo)
- [ ] One fresh `npm run agent` + `npm test` pass on the final commit
- [ ] X handles filled in field 6
- [ ] Submit before 15 Dec 23:59 UTC; optional: build-in-public post tagging @coingecko_api and @superteam
