# BRIEF — Avelin · Long Tail Hackathon (CoinGecko API × Superteam), AI Agents track

Researched 2 Dec 2026 from the official Superteam Earn listing and the CoinGecko Long Tail Builder Kit.
Sources:
- Hackathon page: https://superteam.fun/earn/hackathon/long-tail
- AI Agents track listing: https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data
- Builder Kit: https://gcko.io/ao8aje5
- API access claim form (Tally): https://tally.so/r/4arjxO

## Event facts

- Build window: 1–15 Dec 2026. **Submission deadline: 15 Dec 2026, 23:59:59 UTC** (listing `deadline` field). Results: 22 Dec 2026.
- Four tracks (Analytics/Data & Media · AI Agents · Consumer Apps · Trading & Financial Markets), 5 winners per track, 20 winners total.
- Prize pool: $25,000 USDC + one-year CoinGecko API plans valued at $84,240. Per track the headline $27,310 is total value (USDC + plans), not cash.
- AI Agents track prizes: 1st $3,000 USDC + 1-yr Lite plan ($5,988) · 2nd $2,000 USDC + 1-yr Lite plan · 3rd $1,250 USDC + 1-yr Lite plan · 4th and 5th: 1-yr Analyst plan ($1,548), no cash.
- Region: Global. Open to individuals and teams worldwide, subject to Superteam Earn terms and CoinGecko's regional eligibility requirements.
- Listing is `agentAccess: HUMAN_ONLY` — the Earn submission itself must be made from a human's Earn account.

## Submission fields (Superteam Earn, AI Agents track — exact, from the listing)

All required unless marked optional:
1. **Public GitHub repository** (link)
2. **Demo video, up to 3 minutes** (link — YouTube, Loom or X, viewable by anyone with the link)
3. **Project name and one-line pitch** (text)
4. **What role does Coingecko API play in your project?** (text)
5. **How does your project use Solana?** (text)
6. **Team members' X handles** (text)
7. Any feedback on building with Coingecko API? (text, optional)

Plus, per the listing's "What to submit":
- A link to the live app or demo. If there is no UI (an agent or bot), link the repo. (Avelin has a dashboard UI, so a live-demo link or the repo + run instructions both work; a hosted demo is a plus.)
- A README with: setup steps, an `.env.example` (no real keys), a short "How Coingecko API is used" section, a "How Solana is used" section, **two to four screenshots or GIFs**, and (for existing projects) what was built from 1 Dec onwards.
- CoinGecko API data attributed wherever it is shown ("Data by CoinGecko API"), per the attribution guide.

## Judging criteria (exact, from the listing)

- **Usefulness:** a real problem for a specific user. Would someone use it next week?
- **Coingecko data at work:** the data drives the product, and it's used well.
- **Execution:** it works end to end, and a judge can run it from the README.
- **Solana integration:** meaningful use of Solana — onchain data, wallets, payments, programs, Actions or Blinks.
- **Design and demo:** clear UX and a clear 3-minute story.
- **This track's lens:** does the agent act reliably on its own, and are its answers grounded in data (every number traceable to data, not invented)?

Explicitly NOT considered for prizes: slides/mock-ups/concept video without a working build; projects that mention CoinGecko but don't use the API meaningfully; a template, starter or Builder Kit recipe with a new skin and little else; leaked API keys or fabricated results; one project entered in several tracks.

## Rules that shape this build

- **Prior work:** Projects must be built during the hackathon. An existing project may enter only with a new, clearly separate feature built from 1 Dec, which the README must describe. (Avelin is built from scratch in this window.)
- **Multiple tracks:** One project, one track. A team may enter several tracks with *different* projects and can win once per track. Avelin enters AI Agents only.
- **"Uses Solana" in practice** (listing eligibility text): "The project must use Solana: Solana onchain data, or a user connects a Solana wallet, signs a transaction, pays, or uses a Solana program." → Avelin satisfies this via CoinGecko's Solana onchain data (network `solana`: pools, tokens, OHLCV keyed by real Solana mint/pool addresses), and additionally anchors signal digests on Solana devnet via Memo transactions (see README).
- **CoinGecko API must be a core part of the product** — other APIs/infrastructure are welcome but cannot substitute.
- **Never commit API keys.** Leaked keys or fabricated results take an entry out of the running. Keys live in `.env` only; repo ships `.env.example`.
- **Attribution:** every screen/report showing the data must carry "Data by CoinGecko API".
- The agent does **not** have to trade (listing FAQ: research, monitoring and reporting agents are just as welcome). Avelin issues signals only; it never moves funds.

## Free CoinGecko Analyst API access — how builders register

- **Form: https://tally.so/r/4arjxO** (Tally). Join Superteam Earn first — the form asks for your Earn profile link.
- Form fields: email address (key is emailed there) · name · X handle/profile (optional) · **Superteam Earn profile link** · GitHub profile URL (optional) · country of residence (required, for hackathon eligibility).
- **Claim deadline: 12 Dec 2026, 23:59 UTC** (per the track listing).
- What you get: a CoinGecko API key with Analyst plan access — 500k calls, 500 RPM, REST API + WebSocket (no webhooks) — free until 31 Dec 2026. Includes Analyst-only endpoints such as onchain megafilter.
- Key terms: key is for your own hackathon project only; don't share/sell/publish it or resell data; no requesting several keys or working around rate limits; CoinGecko may revoke; access ends 31 Dec 2026.
- Note: keyless public CoinGecko API already serves the core onchain pool endpoints used by Avelin (verified 2 Dec). Token-info / OHLCV / simple token-price onchain endpoints return 401 without a key, so the Analyst key materially deepens the product (richer token metadata + OHLCV trend scoring).

## Demo / video requirements

- Demo video is a **required** submission field: max 3 minutes, hosted on YouTube, Loom or X, viewable by anyone with the link.
- README must include 2–4 screenshots or GIFs of the product.

## Needs the user (cannot be done by the agent)

1. **Superteam Earn account + profile** — needed twice: (a) the Tally claim form requires an Earn profile link; (b) the final submission is made from the user's Earn account (listing is HUMAN_ONLY). User must create/log in to Earn and share the profile URL.
2. **Submit the Tally form** (https://tally.so/r/4arjxO) with the user's email/name/country — the Analyst key is emailed to the user. Deadline 12 Dec 23:59 UTC. Once received, the user puts the key in the local `.env` (never in the repo/chat history beyond that).
3. **GitHub**: the submission needs a *public* GitHub repository — the user pushes this repo to their GitHub account (or authorises the push) before submitting.
4. **Demo video**: record/upload a ≤3-minute walkthrough (YouTube/Loom/X, public link). The agent can prepare a shot-by-shot script; recording/uploading needs the user.
5. **Dashboard screenshots/GIFs** for the README (2–4) — can be captured from the running dashboard; user to approve/place final images, or capture them while recording the video.
6. **Team members' X handles** for the submission form — user provides the handle(s) to list.
7. **Final submission on Superteam Earn** before 15 Dec 23:59 UTC, from the user's account, using the field texts drafted in SUBMISSION.md (prepared by the agent).
8. **(Optional, 1 minute) Fund the agent's Solana devnet address** — the devnet memo anchoring is built and unit-tested, but the public devnet RPC faucet is closed, so the first on-chain anchor needs the address funded once from https://faucet.solana.com (needs a browser; the address is printed by `node src/agent.js --memo`, currently `G73ryCLLQgPUY5uBeRrcYhnNzBHF8aTUVgFDpTqpuqpQ`). Only affects the anchor demo; reports and dashboard work without it.

## Build status

- [x] Phase 1 research (this file)
- [x] Agent loop: live CoinGecko Solana onchain data → scoring → signals report (see repo `reports/`)
- [x] Watchlist state + EXIT-signal logic across runs
- [x] Web dashboard (watchlist, scores, decisions with reasons, "Data by CoinGecko API" attribution)
- [x] Solana devnet memo anchoring of signal digests (implemented + unit-tested; first broadcast waits on a one-time faucet funding — see "Needs the user" #8)
- [x] End-to-end run verified in this VM; sample report committed under `reports/`
- [ ] Screenshots/GIFs in README (needs user — see above)
- [ ] Demo video (needs user)
- [ ] Public GitHub push (needs user)
- [ ] Tally claim + Analyst key in `.env` (needs user; deepens data, not a blocker)
- [ ] Final Earn submission (needs user; texts pre-drafted in SUBMISSION.md)
