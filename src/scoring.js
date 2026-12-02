/**
 * Avelin scoring engine.
 *
 * Pure functions: a normalized token/pool snapshot in, an explainable score out.
 * Every score ships with the reasons that produced it, and every reason cites the
 * actual number from CoinGecko data — the agent never invents figures.
 *
 * Snapshot shape (built by src/coingecko.js):
 * {
 *   mint, symbol, name, poolAddress, dex,
 *   priceUsd, fdvUsd, marketCapUsd, reserveUsd,
 *   volumeUsd:   { m5, h1, h6, h24 },
 *   priceChange: { m5, m15, h1, h6, h24 },          // percent
 *   txns: { h1: {buys,sells,buyers,sellers}, h24: {...} },
 *   poolCreatedAt,                                   // ISO string
 *   ohlcvTrendPct: number|null                       // optional, from OHLCV candles
 * }
 */

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const fmtUsd = (v) =>
  v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${v.toFixed(0)}`;
const fmtPct = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;

/* ------------------------------- momentum ------------------------------- */

function momentumScore(s) {
  const h24 = num(s.priceChange?.h24);
  const h1 = num(s.priceChange?.h1);
  const reasons = [];
  let score;

  // Piecewise map of the 24h move: strong-but-sane gains score best,
  // parabolic moves are discounted (chasing risk), dumps score near zero.
  if (h24 <= -80) score = 2;
  else if (h24 <= -50) score = 10;
  else if (h24 <= -20) score = 25;
  else if (h24 <= 0) score = 42;
  else if (h24 <= 20) score = 62;
  else if (h24 <= 50) score = 78;
  else if (h24 <= 120) score = 86;
  else if (h24 <= 250) score = 74;
  else score = 55; // parabolic
  reasons.push(`24h price change ${fmtPct(h24)} (CoinGecko pool data)`);

  // 1h confirmation: is the move still alive, or already reversing?
  if (h1 >= 3) { score += 6; reasons.push(`1h change ${fmtPct(h1)} — momentum still advancing`); }
  else if (h1 <= -8) { score -= 12; reasons.push(`1h change ${fmtPct(h1)} — short-term reversal under way`); }
  else if (h1 <= -3) { score -= 6; reasons.push(`1h change ${fmtPct(h1)} — momentum cooling`); }
  else reasons.push(`1h change ${fmtPct(h1)} — no strong short-term confirmation`);

  // Optional OHLCV trend (Analyst/key endpoint): agreement raises confidence.
  if (Number.isFinite(s.ohlcvTrendPct)) {
    const t = s.ohlcvTrendPct;
    if ((t > 0 && h24 > 0) || (t < 0 && h24 < 0)) {
      score += 4;
      reasons.push(`OHLCV trend ${fmtPct(t)} over the sampled window agrees with the 24h move`);
    } else {
      score -= 4;
      reasons.push(`OHLCV trend ${fmtPct(t)} disagrees with the headline 24h move — treat with care`);
    }
  }
  return { score: clamp(Math.round(score)), reasons };
}

/* ------------------------------- liquidity ------------------------------ */

function liquidityScore(s) {
  const reserve = num(s.reserveUsd);
  const fdv = num(s.fdvUsd);
  const reasons = [];
  // Log-scale: $5k is nearly untradeable, $500k is comfortable for long-tail size.
  let score = clamp(((Math.log10(Math.max(reserve, 1)) - 3.7) / (5.7 - 3.7)) * 100);
  reasons.push(`pool liquidity (reserve) ${fmtUsd(reserve)}`);

  if (fdv > 0 && reserve > 0) {
    const ratio = fdv / reserve;
    if (ratio > 50) {
      score -= 18;
      reasons.push(`FDV ${fmtUsd(fdv)} is ${ratio.toFixed(0)}x pool liquidity — thin book, exits will slip hard`);
    } else if (ratio > 20) {
      score -= 8;
      reasons.push(`FDV ${fmtUsd(fdv)} is ${ratio.toFixed(0)}x pool liquidity — size positions accordingly`);
    } else {
      reasons.push(`FDV ${fmtUsd(fdv)} is ${ratio.toFixed(1)}x pool liquidity — reasonable backing`);
    }
  }
  return { score: clamp(Math.round(score)), reasons };
}

/* ----------------------------- volume health ---------------------------- */

function volumeHealthScore(s) {
  const reserve = Math.max(num(s.reserveUsd), 1);
  const vol24 = num(s.volumeUsd?.h24);
  const tx = s.txns?.h24 ?? {};
  const buys = num(tx.buys), sells = num(tx.sells);
  const traders = num(tx.buyers) + num(tx.sellers);
  const reasons = [];
  let score = 50;

  const turnover = vol24 / reserve;
  if (turnover >= 0.5 && turnover <= 6) { score += 22; reasons.push(`24h volume ${fmtUsd(vol24)} = ${turnover.toFixed(1)}x liquidity — healthy turnover`); }
  else if (turnover > 6 && turnover <= 20) { score += 8; reasons.push(`24h volume ${fmtUsd(vol24)} = ${turnover.toFixed(1)}x liquidity — very hot, sustainable only while interest lasts`); }
  else if (turnover > 20) { score -= 10; reasons.push(`24h volume ${fmtUsd(vol24)} = ${turnover.toFixed(1)}x liquidity — extreme churn, wash-trading risk`); }
  else if (turnover >= 0.1) { score += 4; reasons.push(`24h volume ${fmtUsd(vol24)} = ${turnover.toFixed(2)}x liquidity — modest activity`); }
  else { score -= 18; reasons.push(`24h volume only ${fmtUsd(vol24)} (${turnover.toFixed(3)}x liquidity) — market is nearly dead`); }

  const total = buys + sells;
  if (total > 0) {
    const buyShare = buys / total;
    if (buyShare >= 0.58) { score += 14; reasons.push(`buy pressure: ${(buyShare * 100).toFixed(0)}% of ${total.toLocaleString()} txns in 24h were buys`); }
    else if (buyShare <= 0.40) { score -= 14; reasons.push(`distribution: only ${(buyShare * 100).toFixed(0)}% of ${total.toLocaleString()} txns in 24h were buys`); }
    else reasons.push(`balanced flow: ${(buyShare * 100).toFixed(0)}% of ${total.toLocaleString()} txns in 24h were buys`);
  }

  if (traders >= 1000) { score += 10; reasons.push(`${traders.toLocaleString()} unique traders in 24h — broad participation`); }
  else if (traders >= 200) { score += 4; reasons.push(`${traders.toLocaleString()} unique traders in 24h`); }
  else if (traders > 0) { score -= 8; reasons.push(`only ${traders.toLocaleString()} unique traders in 24h — a handful of wallets can move this`); }

  return { score: clamp(Math.round(score)), reasons };
}

/* ------------------------------- risk flags ----------------------------- */

function riskFlags(s, now = new Date()) {
  const flags = [];
  const reserve = num(s.reserveUsd);
  const fdv = num(s.fdvUsd);
  const h24 = num(s.priceChange?.h24);
  const vol24 = num(s.volumeUsd?.h24);
  const tx1 = s.txns?.h1 ?? {};
  const ageH = s.poolCreatedAt ? (now - new Date(s.poolCreatedAt)) / 3.6e6 : null;

  if (ageH !== null && ageH < 1)
    flags.push({ flag: 'POOL_VERY_NEW', severity: 'high', detail: `pool created ${Math.max(1, Math.round(ageH * 60))} minutes ago — no track record, highest rug base-rate` });
  else if (ageH !== null && ageH < 24)
    flags.push({ flag: 'POOL_NEW', severity: 'medium', detail: `pool is ${ageH.toFixed(1)}h old — still in its first day` });

  if (reserve < 10_000)
    flags.push({ flag: 'THIN_LIQUIDITY', severity: 'high', detail: `liquidity ${fmtUsd(reserve)} is under $10k — a single sell can crater the price` });
  else if (reserve < 50_000)
    flags.push({ flag: 'LOW_LIQUIDITY', severity: 'medium', detail: `liquidity ${fmtUsd(reserve)} is under $50k` });

  if (h24 > 300)
    flags.push({ flag: 'PARABOLIC', severity: 'high', detail: `up ${fmtPct(h24)} in 24h — parabolic moves in long-tail tokens usually retrace violently` });
  if (h24 < -50)
    flags.push({ flag: 'DUMPING', severity: 'high', detail: `down ${fmtPct(h24)} in 24h — catching a falling knife` });

  const t1 = num(tx1.buys) + num(tx1.sells);
  if (t1 >= 20) {
    const sellShare = num(tx1.sells) / t1;
    if (sellShare > 0.7)
      flags.push({ flag: 'SELL_PRESSURE_1H', severity: 'medium', detail: `${(sellShare * 100).toFixed(0)}% of last-hour txns were sells` });
  }

  if (fdv > 0 && fdv < 50_000)
    flags.push({ flag: 'MICRO_FDV', severity: 'medium', detail: `FDV only ${fmtUsd(fdv)} — trivially manipulated by one wallet` });
  if (!fdv)
    flags.push({ flag: 'FDV_UNKNOWN', severity: 'medium', detail: 'CoinGecko reports no FDV for this token yet (total supply unknown) — valuation figures are unreliable' });

  if (reserve > 0 && vol24 / reserve > 25)
    flags.push({ flag: 'EXTREME_TURNOVER', severity: 'medium', detail: `24h volume is ${(vol24 / reserve).toFixed(0)}x liquidity — churn pattern consistent with wash trading` });

  return flags;
}

const SEVERITY_PENALTY = { high: 14, medium: 6 };

/* ------------------------------ composite ------------------------------- */

export function scoreToken(snapshot, now = new Date()) {
  const momentum = momentumScore(snapshot);
  const liquidity = liquidityScore(snapshot);
  const volume = volumeHealthScore(snapshot);
  const flags = riskFlags(snapshot, now);
  const penalty = flags.reduce((acc, f) => acc + (SEVERITY_PENALTY[f.severity] ?? 0), 0);

  const composite = clamp(Math.round(
    momentum.score * 0.35 + liquidity.score * 0.25 + volume.score * 0.40 - penalty
  ));

  const hasHigh = flags.some((f) => f.severity === 'high');
  let decision;
  if (composite >= 62 && !hasHigh) decision = 'BUY-WATCH';
  else if (composite >= 45) decision = 'WATCH';
  else decision = 'AVOID';
  // A high-severity structural flag caps the decision at WATCH no matter the score.
  if (hasHigh && decision === 'BUY-WATCH') decision = 'WATCH';

  return {
    score: composite,
    decision,
    components: {
      momentum: momentum.score,
      liquidity: liquidity.score,
      volumeHealth: volume.score,
      riskPenalty: penalty,
    },
    reasons: [...momentum.reasons, ...liquidity.reasons, ...volume.reasons],
    flags,
  };
}

/**
 * EXIT check for a token already on the watchlist.
 * entry = { scoreAtEntry, peakScore, priceAtEntry }
 * Returns { exit: boolean, reasons: string[] }.
 */
export function exitCheck(entry, current) {
  const reasons = [];
  const drop = (entry.peakScore ?? entry.scoreAtEntry) - current.score;
  if (drop >= 18)
    reasons.push(`score fell ${drop} points from its watchlist peak (${entry.peakScore ?? entry.scoreAtEntry} → ${current.score})`);
  if (entry.priceAtEntry > 0 && current.priceUsd > 0) {
    const pct = ((current.priceUsd - entry.priceAtEntry) / entry.priceAtEntry) * 100;
    if (pct <= -35) reasons.push(`price is ${pct.toFixed(1)}% below the watch-entry price`);
  }
  const newHigh = (current.flags ?? []).filter((f) => f.severity === 'high');
  if (newHigh.length)
    reasons.push(`new high-severity risk flag: ${newHigh.map((f) => f.flag).join(', ')}`);
  return { exit: reasons.length > 0, reasons };
}
