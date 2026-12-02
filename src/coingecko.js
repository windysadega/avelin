/**
 * CoinGecko API client for Avelin — Solana onchain data.
 *
 * Works in three modes, chosen from env (see .env.example):
 *  - keyless:      public base, core pool-list endpoints only (they allow keyless access)
 *  - demo key:     public base + `x-cg-demo-api-key` header
 *  - pro key:      pro base + `x-cg-pro-api-key` header (hackathon Analyst key is a pro key)
 *
 * Endpoints used (all CoinGecko API v3, network id "solana"):
 *  - GET /onchain/networks/solana/trending_pools?include=base_token,dex   (keyless OK)
 *  - GET /onchain/networks/solana/new_pools?include=base_token,dex        (keyless OK)
 *  - GET /onchain/networks/solana/tokens/{mint}                           (key required)
 *  - GET /onchain/networks/solana/pools/{pool}/ohlcv/hour                 (key required)
 *  - GET /onchain/simple/networks/solana/token_price/{mints}              (key required)
 *
 * Data by CoinGecko API — https://www.coingecko.com/en/api
 */

const PUBLIC_BASE = 'https://api.coingecko.com/api/v3';
const PRO_BASE = 'https://pro-api.coingecko.com/api/v3';

export function cgConfig(env = process.env) {
  const proKey = env.COINGECKO_PRO_API_KEY?.trim();
  const demoKey = env.COINGECKO_DEMO_API_KEY?.trim();
  if (proKey) return { base: env.COINGECKO_API_BASE || PRO_BASE, headers: { 'x-cg-pro-api-key': proKey }, mode: 'pro', minIntervalMs: 250 };
  if (demoKey) return { base: env.COINGECKO_API_BASE || PUBLIC_BASE, headers: { 'x-cg-demo-api-key': demoKey }, mode: 'demo', minIntervalMs: 1500 };
  return { base: env.COINGECKO_API_BASE || PUBLIC_BASE, headers: {}, mode: 'keyless', minIntervalMs: 6500 };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CoinGeckoClient {
  constructor(env = process.env) {
    this.cfg = cgConfig(env);
    this.lastCall = 0;
  }

  async get(path, { keyRequired = false } = {}) {
    if (keyRequired && this.cfg.mode === 'keyless') return null; // known 401 — don't burn rate limit
    const wait = this.cfg.minIntervalMs - (Date.now() - this.lastCall);
    if (wait > 0) await sleep(wait);
    for (let attempt = 0; attempt < 4; attempt++) {
      this.lastCall = Date.now();
      const res = await fetch(`${this.cfg.base}${path}`, {
        headers: { accept: 'application/json', 'user-agent': 'avelin-agent/0.1 (Long Tail hackathon)', ...this.cfg.headers },
      });
      // Keyless public access intermittently answers 401/429 when its shared
      // rate bucket is hot — back off and retry. With a key, 401 means the key
      // itself is wrong/missing for that endpoint: don't retry, degrade.
      if (res.status === 429 || (res.status === 401 && this.cfg.mode === 'keyless')) {
        const backoff = 5000 * (attempt + 1);
        console.warn(`[coingecko] ${res.status} on ${path} — backing off ${backoff}ms`);
        await sleep(backoff);
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        console.warn(`[coingecko] ${res.status} on ${path} (needs an API key — continuing without it)`);
        return null;
      }
      if (!res.ok) throw new Error(`CoinGecko ${res.status} on ${path}`);
      return res.json();
    }
    console.warn(`[coingecko] giving up on ${path} after retries`);
    return null;
  }

  /** Trending or new Solana pools, normalized to scoring snapshots. */
  async fetchPools(kind = 'trending', pages = 1) {
    const out = [];
    // `include=` enrichment needs an API key; keyless mode reads token identity
    // from the pool relationships + pair name instead (same data, less metadata).
    const include = this.cfg.mode === 'keyless' ? '' : '?include=base_token,dex&';
    const sep = include ? '&' : '?';
    for (let page = 1; page <= pages; page++) {
      const json = await this.get(`/onchain/networks/solana/${kind}_pools${include}${sep}page=${page}`);
      if (!json?.data) break;
      const included = new Map((json.included ?? []).map((i) => [i.id, i]));
      for (const pool of json.data) out.push(normalizePool(pool, included));
      if (json.data.length === 0) break;
    }
    return out;
  }

  /** Token metadata + market snapshot for one Solana mint (key required). */
  async fetchTokenInfo(mint) {
    const json = await this.get(`/onchain/networks/solana/tokens/${mint}`, { keyRequired: true });
    return json?.data?.attributes ?? null;
  }

  /** OHLCV trend (% change across the sampled window) for one pool (key required). */
  async fetchOhlcvTrendPct(poolAddress, hours = 24) {
    const json = await this.get(
      `/onchain/networks/solana/pools/${poolAddress}/ohlcv/hour?aggregate=4&limit=${Math.ceil(hours / 4)}`,
      { keyRequired: true }
    );
    const list = json?.data?.attributes?.ohlcv_list;
    if (!list || list.length < 2) return null;
    const first = list[list.length - 1][4]; // oldest close
    const last = list[0][4];               // newest close
    if (!first) return null;
    return ((last - first) / first) * 100;
  }
}

/** CoinGecko pool JSON:API object -> flat snapshot for the scoring engine. */
export function normalizePool(pool, included = new Map()) {
  const a = pool.attributes ?? {};
  const baseRel = pool.relationships?.base_token?.data;
  const baseTok = baseRel ? included.get(baseRel.id) : null;
  const mint = baseTok?.attributes?.address ?? (baseRel?.id ?? '').replace(/^solana_/, '');
  const dex = pool.relationships?.dex?.data?.id ?? 'unknown';
  const pc = a.price_change_percentage ?? {};
  const vol = a.volume_usd ?? {};
  const tx = a.transactions ?? {};
  const win = (w) => ({
    buys: tx[w]?.buys ?? 0, sells: tx[w]?.sells ?? 0,
    buyers: tx[w]?.buyers ?? 0, sellers: tx[w]?.sellers ?? 0,
  });
  return {
    mint,
    symbol: baseTok?.attributes?.symbol ?? (a.name ?? '').split(' / ')[0] ?? '?',
    name: baseTok?.attributes?.name ?? (a.name ?? '').split(' / ')[0] ?? '',
    imageUrl: baseTok?.attributes?.image_url ?? null,
    coingeckoCoinId: baseTok?.attributes?.coingecko_coin_id ?? null,
    poolAddress: a.address,
    poolName: a.name,
    dex,
    priceUsd: +a.base_token_price_usd || 0,
    fdvUsd: +a.fdv_usd || 0,
    marketCapUsd: +a.market_cap_usd || 0,
    reserveUsd: +a.reserve_in_usd || 0,
    volumeUsd: { m5: +vol.m5 || 0, h1: +vol.h1 || 0, h6: +vol.h6 || 0, h24: +vol.h24 || 0 },
    priceChange: { m5: +pc.m5 || 0, m15: +pc.m15 || 0, h1: +pc.h1 || 0, h6: +pc.h6 || 0, h24: +pc.h24 || 0 },
    txns: { h1: win('h1'), h6: win('h6'), h24: win('h24') },
    poolCreatedAt: a.pool_created_at ?? null,
    ohlcvTrendPct: null,
  };
}
