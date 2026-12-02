/**
 * Solana devnet memo anchoring for Avelin.
 *
 * After each agent cycle, Avelin can anchor the SHA-256 digest of its signals
 * report on Solana devnet as a Memo-program transaction. Anyone can later
 * verify that the report existed, byte for byte, at that time — the agent's
 * decisions are tamper-evident and grounded, which is this track's judging lens.
 *
 * Zero dependencies: ed25519 + transaction serialization use Node built-ins.
 * Devnet ONLY: the module refuses RPC URLs that don't say "devnet".
 * Failures never break the agent loop — they return { ok: false, reason }.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

/* ------------------------------- base58 -------------------------------- */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58encode(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  return '1'.repeat(zeros) + out;
}
export function b58decode(str) {
  let n = 0n;
  for (const c of str) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error(`invalid base58 char: ${c}`);
    n = n * 58n + BigInt(i);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  const body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, 'hex');
  let zeros = 0;
  while (zeros < str.length && str[zeros] === '1') zeros++;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

/* ------------------------------- keypair ------------------------------- */
const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

function keyObjectFromSeed(seed32) {
  return crypto.createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519_PREFIX, seed32]),
    format: 'der',
    type: 'pkcs8',
  });
}
function pubkeyFromSeed(seed32) {
  const spki = crypto.createPublicKey(keyObjectFromSeed(seed32)).export({ format: 'der', type: 'spki' });
  return Buffer.from(spki).subarray(-32);
}

/**
 * Load a keypair from SOLANA_KEYPAIR_PATH (Solana CLI JSON: 64-byte array),
 * or generate one and persist it under dataDir (gitignored). Returns
 * { secretKey: Buffer(64), publicKey: Buffer(32), address }.
 */
export function loadOrCreateKeypair(env = process.env, dataDir = 'data') {
  const file = env.SOLANA_KEYPAIR_PATH;
  if (file && fs.existsSync(file)) {
    const arr = JSON.parse(fs.readFileSync(file, 'utf8'));
    const secret = Buffer.from(arr);
    return { secretKey: secret, publicKey: secret.subarray(32), address: b58encode(secret.subarray(32)) };
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const local = path.join(dataDir, 'devnet-keypair.json');
  if (fs.existsSync(local)) {
    const arr = JSON.parse(fs.readFileSync(local, 'utf8'));
    const secret = Buffer.from(arr);
    return { secretKey: secret, publicKey: secret.subarray(32), address: b58encode(secret.subarray(32)) };
  }
  const seed = crypto.randomBytes(32);
  const pub = pubkeyFromSeed(seed);
  const secret = Buffer.concat([seed, pub]);
  fs.writeFileSync(local, JSON.stringify([...secret]), { mode: 0o600 });
  return { secretKey: secret, publicKey: pub, address: b58encode(pub) };
}

/* --------------------------------- RPC --------------------------------- */
export class DevnetRpc {
  constructor(url) {
    if (!/devnet/i.test(url)) throw new Error(`refusing non-devnet RPC for anchoring: ${url}`);
    this.url = url;
    this.id = 0;
  }
  async call(method, params = []) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params }),
    });
    const json = await res.json();
    if (json.error) throw new Error(`${method}: ${json.error.message ?? JSON.stringify(json.error)}`);
    return json.result;
  }
  getBalance(addr) { return this.call('getBalance', [addr]).then((r) => r.value); }
  async airdrop(addr, lamports = 1_000_000_000) { return this.call('requestAirdrop', [addr, lamports]); }
  async latestBlockhash() {
    const r = await this.call('getLatestBlockhash', [{ commitment: 'finalized' }]);
    return r.value.blockhash;
  }
  sendRawTx(bytes) {
    return this.call('sendTransaction', [bytes.toString('base64'), { encoding: 'base64', maxRetries: 3 }]);
  }
  async confirm(sig, timeoutMs = 45_000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const r = await this.call('getSignatureStatuses', [[sig]]);
      const st = r.value?.[0];
      if (st?.err) throw new Error(`tx failed on-chain: ${JSON.stringify(st.err)}`);
      if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return st;
      await new Promise((r2) => setTimeout(r2, 2000));
    }
    throw new Error('confirmation timeout');
  }
}

/* ---------------------------- tx construction --------------------------- */
function compactU16(n) {
  const out = [];
  let v = n;
  for (;;) {
    let b = v & 0x7f;
    v >>= 7;
    if (v) { out.push(b | 0x80); } else { out.push(b); break; }
  }
  return Buffer.from(out);
}

export function buildMemoTx({ feePayer, blockhash, memo }) {
  const memoProg = b58decode(MEMO_PROGRAM_ID);
  const keys = [Buffer.from(feePayer), memoProg];
  const header = Buffer.from([1, 0, 1]); // 1 signer, 0 ro-signed, 1 ro-unsigned (memo program)
  const data = Buffer.from(memo, 'utf8');
  const ix = Buffer.concat([
    Buffer.from([1]),              // programIdIndex -> memo program
    compactU16(0),                 // no accounts
    compactU16(data.length), data, // instruction data
  ]);
  const message = Buffer.concat([
    header,
    compactU16(keys.length), ...keys,
    b58decode(blockhash),
    compactU16(1), ix,
  ]);
  return message;
}

export function signMessage(message, secretKey64) {
  const keyObj = keyObjectFromSeed(Buffer.from(secretKey64).subarray(0, 32));
  const sig = crypto.sign(null, message, keyObj);
  return Buffer.concat([compactU16(1), sig, message]);
}

/* ------------------------------ public API ------------------------------ */
/**
 * Anchor a report digest on Solana devnet. Returns
 * { ok: true, signature, address, explorer } or { ok: false, reason }.
 */
export async function anchorDigest(digestHex, { env = process.env, label = 'AVELIN' } = {}) {
  try {
    const rpc = new DevnetRpc(env.SOLANA_DEVNET_RPC || 'https://api.devnet.solana.com');
    const kp = loadOrCreateKeypair(env);
    let balance = await rpc.getBalance(kp.address);
    if (balance < 100_000) {
      try {
        const airdropSig = await rpc.airdrop(kp.address);
        await rpc.confirm(airdropSig, 30_000);
        balance = await rpc.getBalance(kp.address);
      } catch (e) {
        return { ok: false, reason: `devnet faucet unavailable (${e.message}); fund ${kp.address} with devnet SOL and retry`, address: kp.address };
      }
    }
    if (balance < 100_000) return { ok: false, reason: `devnet balance too low at ${kp.address}`, address: kp.address };
    const memo = `${label} ${new Date().toISOString()} sha256:${digestHex}`;
    const blockhash = await rpc.latestBlockhash();
    const message = buildMemoTx({ feePayer: kp.publicKey, blockhash, memo });
    const raw = signMessage(message, kp.secretKey);
    const signature = await rpc.sendRawTx(raw);
    await rpc.confirm(signature);
    return {
      ok: true, signature, address: kp.address, memo,
      explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
    };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}
