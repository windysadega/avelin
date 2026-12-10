# Avelin — Long-Tail Solana Token Agent

**Long Tail hackathon (CoinGecko API × Superteam) · AI Agents track**

Built by **Tatiana Nugraha** for Long Tail: A CoinGecko API × Superteam Hackathon on Solana
(1–15 December 2026), AI Agents track.

Avelin is an autonomous research agent that watches the long tail of Solana tokens — the
thousands of small pools where most of the risk and most of the opportunity sit — and turns
live CoinGecko data into explainable trading-watch decisions:

- **BUY-WATCH** — strong, well-backed momentum worth watching closely
- **WATCH** — interesting, but something structural holds it back
- **AVOID** — weak, dying, or dangerous right now
- **EXIT** — a token already on the watchlist has deteriorated: score collapse, price
  drawdown, or a new high-severity risk flag

Every decision ships with its reasons, and every reason cites the actual number from
CoinGecko data — nothing is invented. Avelin never trades and never moves funds; it is a
research and monitoring agent (the track FAQ explicitly welcomes those).

![Avelin dashboard](docs/screenshot-dashboard.png)
_The live dashboard, captured 10 Dec 2026 from a Pro-mode (Analyst key) run — the same data as the committed sample report._

![Signals report](docs/screenshot-report.png)
_The signals report — or read the real thing: [`reports/sample-signals.md`](reports/sample-signals.md), generated from live data._

## Why this exists

Long-tail Solana tokens are where retail users get hurt: pools created minutes ago,
liquidity that vanishes, parabolic charts that retrace in one candle. A human can't watch
hundreds of pools at once. Avelin can — it scores every candidate the same way, every
cycle, and writes down *why*. Its watchlist persists between runs, so it notices when a
token it liked starts to rot and says EXIT with the evidence attached.

## How CoinGecko API is used

CoinGecko API is the agent's only market data source and the core of the product:

| Endpoint (API v3, network `solana`) | What Avelin does with it |
| --- | --- |
| `GET /onchain/networks/solana/trending_pools` | Candidate discovery — what's hot right now |
| `GET /onchain/networks/solana/new_pools` | Candidate discovery — pools created moments ago (highest-risk segment) |
| `GET /onchain/networks/solana/tokens/{mint}` | Token enrichment: metadata, supply-derived figures *(key-gated)* |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour` | Trend confirmation: does the candle trend agree with the headline 24h move? *(key-gated)* |
| `GET /onchain/simple/networks/solana/token_price/{mints}` | Spot cross-checks *(key-gated; supported by the client config)* |

From each pool Avelin consumes: base-token price (USD + native), 5m–24h price changes,
per-window volume, per-window transaction counts (buys/sells/unique traders), reserve
(liquidity), FDV, market cap, pool creation time, DEX id, and the base-token mint address.

**Key modes.** With no key, the public API serves the two pool-list endpoints and Avelin
runs in `keyless` mode (slower, rate-limited, less enrichment). A Demo key raises limits.
A Pro key — e.g. the free Analyst key hackathon builders claim — unlocks token info and
OHLCV and runs at 500 RPM. Mode is chosen automatically from `.env`
(`COINGECKO_DEMO_API_KEY` / `COINGECKO_PRO_API_KEY`). Keys are never committed; see
`.env.example`.

## How Solana is used

- **Solana onchain data is the product's subject.** Every candidate is a real Solana token
  identified by its mint address, trading in a real Solana pool (Raydium, PumpSwap, Meteora,
  Orca…) as reported by CoinGecko's Solana onchain endpoints. Decisions, watchlists and
  reports are all keyed by Solana mints and pool addresses, with explorer-verifiable identity.
- **Tamper-evident decisions on Solana devnet.** With `--memo`, each cycle's report is
  hashed (SHA-256) and the digest is written to **Solana devnet** in a Memo-program
  transaction (`AVELIN <timestamp> sha256:<digest>`), signed by the agent's own devnet
  keypair. Anyone can later prove the report existed, byte for byte, at that time — the
  agent can't quietly rewrite its track record. Implementation: `src/solanaMemo.js`,
  zero dependencies, devnet-only by construction (it refuses non-devnet RPC URLs).
  Status in this environment: the transaction path is built and unit-tested; the public
  devnet RPC faucet is closed, so the first anchor needs the agent's devnet address funded
  once from https://faucet.solana.com (address is printed when you run with `--memo`).
  Until then the step degrades gracefully and the report says so — it never blocks a cycle.

## How the agent decides

Composite score 0–100 per token (`src/scoring.js`, pure functions, unit-tested):

- **Momentum (35%)** — 24h move mapped piecewise (strong-but-sane beats parabolic), 1h
  confirmation/reversal, optional OHLCV trend agreement.
- **Liquidity (25%)** — reserve on a log scale, FDV-to-liquidity ratio penalty.
- **Volume health (40%)** — volume/liquidity turnover band, buy-vs-sell pressure,
  unique-trader breadth.
- **Risk flags (penalties + decision caps)** — pool age (minutes-old = high), thin
  liquidity, parabolic move, dumping, 1h sell pressure, micro/unknown FDV, extreme
  turnover (wash-trading pattern). Any high-severity flag caps the decision at WATCH.

Watchlist diffing across cycles produces EXIT signals: score down ≥18 from peak, price
down ≥35% from entry, or a new high-severity flag.

## Run it

Requirements: Node.js ≥ 18. No dependencies to install.

```bash
cp .env.example .env        # optional: add your CoinGecko API key
npm run agent               # one cycle -> reports/signals-<timestamp>.md/.json
npm run agent:watch         # loop every AVELIN_POLL_MINUTES (default 15)
npm run dashboard           # http://localhost:4173 — watchlist, scores, decisions
npm test                    # scoring + Solana helper smoke tests (8 tests)
node src/agent.js --memo    # one cycle + anchor the report digest on Solana devnet
```

A judge can verify end-to-end from this README alone: run `npm run agent`, open the
generated report, compare any figure against CoinGecko. A real captured run is committed
at [`reports/sample-signals.md`](reports/sample-signals.md) (60 pools fetched, 30 long-tail
tokens scored: 15 BUY-WATCH · 1 WATCH · 14 AVOID, keyless mode, 2 Dec 2026).

## Layout

```
src/coingecko.js   CoinGecko API client (keyless/demo/pro modes, backoff, normalization)
src/scoring.js     scoring engine + risk flags + EXIT logic (pure, tested)
src/agent.js       agent loop: fetch -> score -> watchlist diff -> reports (+ .env loader)
src/solanaMemo.js  Solana devnet memo anchoring (base58, ed25519, tx build — built-ins only)
src/server.js      dashboard server (zero-dependency http)
public/index.html  dashboard UI (watchlist, scores, decisions with reasons)
tests/             node:test smoke tests
reports/           generated signals reports (a live sample is committed)
data/              runtime state (watchlist, latest report, devnet keypair) — gitignored
BRIEF.md           hackathon requirements research + submission checklist
SUBMISSION.md      pre-drafted Superteam Earn submission fields
```

## Screenshots

Both screenshots above are real captures from 10 Dec 2026: the dashboard serving a live
Pro-mode run (`npm run dashboard`), and the signals report generated from live CoinGecko
data. A 91-second demo video walks through the same run.

## Provenance

New project, conceived and built entirely inside the hackathon build window
(first commit 2 Dec 2026). Not a reskin of the Builder Kit recipes — the kit's AI-agent
recipe is a 24/7 chat-style market agent; Avelin's scoring engine, watchlist/EXIT state
machine and devnet anchoring are original to this repo.

## Disclaimer

Avelin is a research tool. Its signals are not financial advice, and it does not execute
trades. Long-tail tokens are extremely risky; most go to zero.

Data by CoinGecko API.
