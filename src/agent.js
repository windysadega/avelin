/**
 * Avelin — AI agent loop.
 *
 * One cycle:
 *  1. Pull live Solana pool data from the CoinGecko API (trending + new pools).
 *  2. Reduce to a long-tail candidate universe (real mints, sane size bands).
 *  3. Score every candidate (momentum / liquidity / volume health / risk flags).
 *  4. Diff against the persistent watchlist -> BUY-WATCH / WATCH / AVOID / EXIT.
 *  5. Write a signals report (JSON + Markdown) and update data/latest.json.
 *  6. Optionally anchor the report's SHA-256 on Solana devnet (Memo tx).
 *
 * The agent never trades and never touches funds. Signals are research output.
 * Data by CoinGecko API — https://www.coingecko.com/en/api
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CoinGeckoClient } from './coingecko.js';
import { scoreToken, exitCheck } from './scoring.js';
import { anchorDigest } from './solanaMemo.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const DATA_DIR = path.join(ROOT, 'data');
const REPORTS_DIR = path.join(ROOT, 'reports');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

/* ------------------------------ tiny dotenv ----------------------------- */
export function loadDotEnv(file = path.join(ROOT, '.env')) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

/* -------------------------------- state --------------------------------- */
function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
  catch { return { watchlist: {}, cycles: 0, lastRun: null, anchors: [] }; }
}
function saveState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

/* ------------------------------ the cycle ------------------------------- */
export async function runCycle({ memo = false } = {}) {
  loadDotEnv();
  const cg = new CoinGeckoClient();
  const state = loadState();
  const now = new Date();
  console.log(`[avelin] cycle start ${now.toISOString()} · CoinGecko API mode: ${cg.cfg.mode}`);

  const pages = Math.max(1, +process.env.AVELIN_POOL_PAGES || 2);
  const maxCandidates = Math.max(5, +process.env.AVELIN_MAX_CANDIDATES || 30);

  const [trending, fresh] = [
    await cg.fetchPools('trending', pages),
    await cg.fetchPools('new', 1),
  ];
  console.log(`[avelin] fetched ${trending.length} trending + ${fresh.length} new pools`);

  // Dedupe by mint — keep the deepest pool per token.
  const byMint = new Map();
  for (const p of [...trending, ...fresh]) {
    if (!p.mint || p.mint.length < 32) continue;
    const prev = byMint.get(p.mint);
    if (!prev || p.reserveUsd > prev.reserveUsd) byMint.set(p.mint, p);
  }

  // Long-tail universe: real activity, below the majors' size band.
  // FDV is only a cap when CoinGecko actually knows the supply — brand-new
  // tokens report no FDV yet; they stay in, carrying an FDV_UNKNOWN flag.
  const universe = [...byMint.values()]
    .filter((p) => p.reserveUsd > 0 && p.volumeUsd.h24 > 0 && (p.fdvUsd === 0 || p.fdvUsd <= 50_000_000))
    .sort((a, b) => b.volumeUsd.h24 - a.volumeUsd.h24)
    .slice(0, maxCandidates);
  console.log(`[avelin] candidate universe: ${universe.length} long-tail tokens`);

  // Optional enrichment (key-gated endpoints): OHLCV trend for the top few.
  for (const p of universe.slice(0, 6)) {
    p.ohlcvTrendPct = await cg.fetchOhlcvTrendPct(p.poolAddress).catch(() => null);
  }

  // Score everything; diff against the watchlist.
  const signals = [];
  const seenMints = new Set();
  for (const snap of universe) {
    seenMints.add(snap.mint);
    const scored = scoreToken(snap, now);
    const entry = state.watchlist[snap.mint];
    let decision = scored.decision;
    let decisionReasons = [];
    if (entry) {
      const ex = exitCheck(
        { scoreAtEntry: entry.scoreAtEntry, peakScore: entry.peakScore, priceAtEntry: entry.priceAtEntry },
        { score: scored.score, priceUsd: snap.priceUsd, flags: scored.flags }
      );
      if (ex.exit) {
        decision = 'EXIT';
        decisionReasons = ex.reasons;
        delete state.watchlist[snap.mint];
      } else {
        entry.peakScore = Math.max(entry.peakScore ?? entry.scoreAtEntry, scored.score);
        entry.lastScore = scored.score;
        entry.lastSeen = now.toISOString();
      }
    }
    if (decision === 'BUY-WATCH' && !entry) {
      state.watchlist[snap.mint] = {
        symbol: snap.symbol, addedAt: now.toISOString(),
        scoreAtEntry: scored.score, peakScore: scored.score,
        priceAtEntry: snap.priceUsd, lastScore: scored.score, lastSeen: now.toISOString(),
      };
    }
    signals.push({ token: snap, ...scored, decision, decisionReasons });
  }

  // Watchlist tokens that vanished from the universe: keep them visible as stale.
  const stale = Object.entries(state.watchlist)
    .filter(([mint]) => !seenMints.has(mint))
    .map(([mint, w]) => ({ mint, ...w }));

  signals.sort((a, b) => b.score - a.score);
  state.cycles += 1;
  state.lastRun = now.toISOString();

  const report = {
    agent: 'Avelin',
    generatedAt: now.toISOString(),
    dataSource: 'CoinGecko API (Solana onchain: trending_pools, new_pools' + (cg.cfg.mode !== 'keyless' ? ', pools/ohlcv' : '') + ')',
    apiMode: cg.cfg.mode,
    attribution: 'Data by CoinGecko API',
    stats: {
      poolsFetched: trending.length + fresh.length,
      candidatesScored: universe.length,
      buyWatch: signals.filter((s) => s.decision === 'BUY-WATCH').length,
      watch: signals.filter((s) => s.decision === 'WATCH').length,
      avoid: signals.filter((s) => s.decision === 'AVOID').length,
      exit: signals.filter((s) => s.decision === 'EXIT').length,
      watchlistSize: Object.keys(state.watchlist).length,
    },
    signals: signals.map((s) => ({
      symbol: s.token.symbol, name: s.token.name, mint: s.token.mint,
      pool: s.token.poolAddress, dex: s.token.dex,
      priceUsd: s.token.priceUsd, fdvUsd: s.token.fdvUsd, reserveUsd: s.token.reserveUsd,
      volume24hUsd: s.token.volumeUsd.h24,
      priceChange: s.token.priceChange,
      decision: s.decision, score: s.score, components: s.components,
      reasons: s.reasons, flags: s.flags, decisionReasons: s.decisionReasons,
    })),
    watchlist: Object.entries(state.watchlist).map(([mint, w]) => ({ mint, ...w })),
    staleWatchlist: stale,
    anchor: null,
  };

  // Canonical digest -> optional Solana devnet memo anchor.
  const digest = crypto.createHash('sha256')
    .update(JSON.stringify({ generatedAt: report.generatedAt, signals: report.signals }))
    .digest('hex');
  report.digest = digest;
  if (memo) {
    console.log('[avelin] anchoring report digest on Solana devnet…');
    report.anchor = await anchorDigest(digest, { env: process.env });
    console.log(`[avelin] anchor: ${report.anchor.ok ? report.anchor.explorer : 'skipped — ' + report.anchor.reason}`);
    if (report.anchor.ok) state.anchors.push({ at: now.toISOString(), signature: report.anchor.signature, digest });
  }

  // Persist: timestamped report + latest.json for the dashboard.
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  fs.writeFileSync(path.join(REPORTS_DIR, `signals-${stamp}.json`), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(REPORTS_DIR, `signals-${stamp}.md`), renderMarkdown(report));
  fs.writeFileSync(path.join(DATA_DIR, 'latest.json'), JSON.stringify(report, null, 2));
  saveState(state);

  console.log(`[avelin] decisions: ${report.stats.buyWatch} BUY-WATCH · ${report.stats.watch} WATCH · ${report.stats.avoid} AVOID · ${report.stats.exit} EXIT · watchlist ${report.stats.watchlistSize}`);
  console.log(`[avelin] report: reports/signals-${stamp}.md · digest sha256:${digest.slice(0, 16)}…`);
  return report;
}

function renderMarkdown(r) {
  const usd = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${(+v).toFixed(2)}`);
  const price = (v) => (v >= 1 ? `$${v.toFixed(4)}` : v > 0 ? `$${v.toPrecision(4)}` : '$0');
  const lines = [];
  lines.push(`# Avelin — signals report`);
  lines.push(``);
  lines.push(`Generated: ${r.generatedAt} · API mode: ${r.apiMode} · ${r.attribution}`);
  lines.push(`Source: ${r.dataSource}`);
  lines.push(`Report digest (SHA-256): \`${r.digest}\``);
  if (r.anchor?.ok) lines.push(`Anchored on Solana devnet: [${r.anchor.signature}](${r.anchor.explorer})`);
  if (r.anchor && !r.anchor.ok) lines.push(`Devnet anchor skipped: ${r.anchor.reason}`);
  lines.push(``);
  lines.push(`Scored ${r.stats.candidatesScored} long-tail Solana tokens from ${r.stats.poolsFetched} pools fetched. ` +
    `Decisions: **${r.stats.buyWatch} BUY-WATCH · ${r.stats.watch} WATCH · ${r.stats.avoid} AVOID · ${r.stats.exit} EXIT**. Watchlist size: ${r.stats.watchlistSize}.`);
  lines.push(``);
  lines.push(`> Avelin is a research agent. It never trades and never moves funds. Signals are not financial advice.`);
  lines.push(``);
  for (const s of r.signals) {
    lines.push(`## ${s.decision} — ${s.symbol} (score ${s.score}/100)`);
    lines.push(``);
    lines.push(`- Token: ${s.name} · mint \`${s.mint}\``);
    lines.push(`- Pool: \`${s.pool}\` on ${s.dex} · price ${price(s.priceUsd)} · FDV ${usd(s.fdvUsd)} · liquidity ${usd(s.reserveUsd)} · 24h volume ${usd(s.volume24hUsd)}`);
    lines.push(`- Components: momentum ${s.components.momentum} · liquidity ${s.components.liquidity} · volume health ${s.components.volumeHealth} · risk penalty −${s.components.riskPenalty}`);
    for (const reason of s.decisionReasons) lines.push(`- **Decision driver:** ${reason}`);
    for (const reason of s.reasons) lines.push(`- ${reason}`);
    for (const f of s.flags) lines.push(`- ⚠️ **${f.flag}** (${f.severity}): ${f.detail}`);
    lines.push(``);
  }
  if (r.watchlist.length) {
    lines.push(`## Watchlist (${r.watchlist.length})`);
    lines.push(``);
    for (const w of r.watchlist)
      lines.push(`- **${w.symbol}** — entered at score ${w.scoreAtEntry} (peak ${w.peakScore}, last ${w.lastScore}) on ${w.addedAt} · mint \`${w.mint}\``);
    lines.push(``);
  }
  lines.push(`---`);
  lines.push(`Data by CoinGecko API · Avelin — Long Tail hackathon, AI Agents track`);
  return lines.join('\n');
}

/* --------------------------------- main --------------------------------- */
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const args = new Set(process.argv.slice(2));
  const memo = args.has('--memo');
  if (args.has('--watch')) {
    loadDotEnv();
    const minutes = Math.max(2, +process.env.AVELIN_POLL_MINUTES || 15);
    console.log(`[avelin] watch mode: a cycle every ${minutes} minutes (Ctrl+C to stop)`);
    for (;;) {
      try { await runCycle({ memo }); } catch (e) { console.error('[avelin] cycle failed:', e.message); }
      await new Promise((r) => setTimeout(r, minutes * 60_000));
    }
  } else {
    try { await runCycle({ memo }); }
    catch (e) { console.error('[avelin] failed:', e.message); process.exit(1); }
  }
}
