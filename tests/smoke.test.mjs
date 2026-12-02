/**
 * Smoke tests for Avelin's scoring + Solana helpers (node:test, zero deps).
 * Run: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreToken, exitCheck } from '../src/scoring.js';
import { b58encode, b58decode, buildMemoTx, MEMO_PROGRAM_ID } from '../src/solanaMemo.js';

const healthy = {
  mint: 'So11111111111111111111111111111111111111112', symbol: 'TEST', name: 'Test',
  poolAddress: 'pool', dex: 'raydium', priceUsd: 1.5, fdvUsd: 8_000_000, marketCapUsd: 8_000_000,
  reserveUsd: 600_000,
  volumeUsd: { m5: 1000, h1: 40_000, h6: 300_000, h24: 1_200_000 },
  priceChange: { m5: 0.5, m15: 1, h1: 4, h6: 12, h24: 45 },
  txns: { h1: { buys: 300, sells: 220, buyers: 200, sellers: 160 }, h24: { buys: 5200, sells: 4100, buyers: 2600, sellers: 2100 } },
  poolCreatedAt: new Date(Date.now() - 30 * 24 * 3.6e6).toISOString(),
  ohlcvTrendPct: null,
};

test('healthy trending token scores as BUY-WATCH with grounded reasons', () => {
  const r = scoreToken(healthy);
  assert.equal(r.decision, 'BUY-WATCH');
  assert.ok(r.score >= 62, `score ${r.score}`);
  assert.ok(r.reasons.length >= 5);
  assert.ok(r.reasons.some((x) => x.includes('24h price change')));
  assert.equal(r.flags.length, 0);
});

test('seconds-old thin pool is flagged and cannot be BUY-WATCH', () => {
  const rug = {
    ...healthy, reserveUsd: 4_000, fdvUsd: 0, volumeUsd: { ...healthy.volumeUsd, h24: 900 },
    priceChange: { ...healthy.priceChange, h24: 420 },
    poolCreatedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  };
  const r = scoreToken(rug);
  assert.notEqual(r.decision, 'BUY-WATCH');
  const flags = r.flags.map((f) => f.flag);
  assert.ok(flags.includes('POOL_VERY_NEW') && flags.includes('THIN_LIQUIDITY') && flags.includes('PARABOLIC'));
});

test('dumping token is AVOID', () => {
  const dump = { ...healthy, priceChange: { ...healthy.priceChange, h1: -12, h24: -68 } };
  const r = scoreToken(dump);
  assert.equal(r.decision, 'AVOID');
  assert.ok(r.flags.some((f) => f.flag === 'DUMPING'));
});

test('exit triggers on score collapse from peak', () => {
  const entry = { scoreAtEntry: 70, peakScore: 84, priceAtEntry: 1.5 };
  const now = { score: 52, priceUsd: 1.45, flags: [] };
  const r = exitCheck(entry, now);
  assert.equal(r.exit, true);
  assert.ok(r.reasons[0].includes('32 points'));
});

test('exit triggers on new high-severity flag even with small score drop', () => {
  const entry = { scoreAtEntry: 70, peakScore: 72, priceAtEntry: 1.5 };
  const now = { score: 66, priceUsd: 1.5, flags: [{ flag: 'THIN_LIQUIDITY', severity: 'high' }] };
  assert.equal(exitCheck(entry, now).exit, true);
});

test('no exit when the watch is healthy', () => {
  const entry = { scoreAtEntry: 70, peakScore: 74, priceAtEntry: 1.5 };
  const now = { score: 71, priceUsd: 1.62, flags: [] };
  assert.equal(exitCheck(entry, now).exit, false);
});

test('base58 round-trips, including the memo program id', () => {
  const bytes = b58decode(MEMO_PROGRAM_ID);
  assert.equal(bytes.length, 32);
  assert.equal(b58encode(bytes), MEMO_PROGRAM_ID);
});

test('memo tx message has the memo program as second account key', () => {
  const payer = b58decode('11111111111111111111111111111111');
  const msg = buildMemoTx({ feePayer: payer, blockhash: '11111111111111111111111111111111', memo: 'AVELIN test sha256:abc' });
  // header(3) + keycount(1) + payer(32) -> next 32 bytes are the memo program id
  assert.equal(b58encode(msg.subarray(36, 68)), MEMO_PROGRAM_ID);
});
