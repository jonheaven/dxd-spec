// ÐXÐ (DXD) v2 reference ledger. Plain JavaScript, no dependencies (Node >= 18).
//
// This is spec.md in executable form. It indexes abstract transactions (see `applyBlock`) and
// keeps pools, LP shares, credits and obligations, exactly as an indexer must. The Dune, DRC-20
// and ÐogeTreats ledgers are outside DXD: a transaction says what those ledgers did in it.
//
// Every amount is a BigInt. Every rule cites the spec section it implements.

import { createHash } from 'node:crypto';

export const ACTIVATION_HEIGHT_MAINNET = 6_510_000;
export const F = 10_000n;
export const VENUE_BPS = 5n;
export const MIN_LIQUIDITY = 1_000n;
export const CREATOR_PAYOUT_MIN = 500_000_000n; // 5 Ð
export const DUST = 100_000n; // 0.001 Ð: a smaller output never relays (Gas Rule)
export const MAX_DELIVERY_FEE = 100_000_000n;
export const MAX_CREATOR_FEE_BPS = 100n;
export const BLOCK_END_TX_INDEX = 99_999_999;
export const DOGE_ID = 'doge:native';
const U128 = (1n << 128n) - 1n;

// ---------------------------------------------------------------------------
// Hashing and addresses (§4.1)
// ---------------------------------------------------------------------------

const sha = (b) => createHash('sha256').update(b).digest();
export const hash160 = (b) => createHash('ripemd160').update(sha(b)).digest();
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const P2PKH_VERSION = 0x1e;
export const P2SH_VERSION = 0x16;

export function b58check(version, payload) {
  const raw = Buffer.concat([Buffer.from([version]), Buffer.from(payload)]);
  const full = Buffer.concat([raw, sha(sha(raw)).subarray(0, 4)]);
  let n = BigInt('0x' + full.toString('hex'));
  let s = '';
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const byte of full) { if (byte === 0) s = '1' + s; else break; }
  return s;
}

/** Decode a base58check address. Returns `{ version, hash }` or null. */
export function decodeAddress(s) {
  if (typeof s !== 'string' || s.length === 0) return null;
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  let bytes = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, 'hex');
  let zeros = 0;
  for (const c of s) { if (c === '1') zeros++; else break; }
  bytes = Buffer.concat([Buffer.alloc(zeros), bytes]);
  if (bytes.length !== 25) return null;
  const body = bytes.subarray(0, 21);
  if (!sha(sha(body)).subarray(0, 4).equals(bytes.subarray(21))) return null;
  return { version: bytes[0], hash: bytes.subarray(1, 21).toString('hex') };
}

/** §5.0 `addr`: a mainnet P2PKH or P2SH address in its exact base58 spelling. */
export function validAddress(s, p2pkhOnly = false) {
  const a = decodeAddress(s);
  if (!a) return false;
  if (a.version !== P2PKH_VERSION && (p2pkhOnly || a.version !== P2SH_VERSION)) return false;
  return b58check(a.version, Buffer.from(a.hash, 'hex')) === s;
}

export const p2pkhAddress = (pubkeyHex) => b58check(P2PKH_VERSION, hash160(Buffer.from(pubkeyHex, 'hex')));

/** §4.1: the one spelling of a vault, its address, and whether it is P2SH. Null if invalid. */
export function vaultFrom(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const m = decimal(v.m);
  const keys = v.keys;
  if (m === null || !Array.isArray(keys) || keys.length < 1 || keys.length > 15) return null;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (typeof k !== 'string' || !/^0[23][0-9a-f]{64}$/.test(k)) return null;
    if (i > 0 && !(keys[i - 1] < k)) return null; // distinct and sorted ascending
  }
  if (m < 1n || m > BigInt(keys.length)) return null;
  if (m === 1n && keys.length === 1) {
    return { m: 1, keys: [...keys], p2sh: false, address: p2pkhAddress(keys[0]) };
  }
  const parts = [Buffer.from([0x50 + Number(m)])];
  for (const k of keys) parts.push(Buffer.from([0x21]), Buffer.from(k, 'hex'));
  parts.push(Buffer.from([0x50 + keys.length, 0xae]));
  const redeem = Buffer.concat(parts);
  return { m: Number(m), keys: [...keys], p2sh: true, address: b58check(P2SH_VERSION, hash160(redeem)), redeemScript: redeem.toString('hex') };
}

// ---------------------------------------------------------------------------
// Strict JSON (§5.0): duplicate keys and JSON numbers are errors. Trailing bytes are ignored.
// ---------------------------------------------------------------------------

class JsonReader {
  constructor(text, strict) { this.t = text; this.i = 0; this.strict = strict; }
  fail(why) { throw new Error(why); }
  ws() { while (this.i < this.t.length && ' \t\n\r'.includes(this.t[this.i])) this.i++; }
  value() {
    this.ws();
    const c = this.t[this.i];
    if (c === '{') return this.object();
    if (c === '[') return this.array();
    if (c === '"') return this.string();
    if (this.t.startsWith('true', this.i)) { this.i += 4; return true; }
    if (this.t.startsWith('false', this.i)) { this.i += 5; return false; }
    if (this.t.startsWith('null', this.i)) { this.i += 4; return null; }
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(this.t.slice(this.i));
    if (!m) this.fail('syntax');
    if (this.strict) this.fail('JSON number');
    this.i += m[0].length;
    return Number(m[0]);
  }
  string() {
    const m = /^"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/.exec(this.t.slice(this.i));
    if (!m) this.fail('string');
    this.i += m[0].length;
    return JSON.parse(m[0]);
  }
  array() {
    this.i++;
    const out = [];
    this.ws();
    if (this.t[this.i] === ']') { this.i++; return out; }
    for (;;) {
      out.push(this.value());
      this.ws();
      const c = this.t[this.i++];
      if (c === ']') return out;
      if (c !== ',') this.fail('array');
    }
  }
  object() {
    this.i++;
    const out = Object.create(null);
    this.ws();
    if (this.t[this.i] === '}') { this.i++; return out; }
    for (;;) {
      this.ws();
      if (this.t[this.i] !== '"') this.fail('key');
      const k = this.string();
      if (this.strict && Object.prototype.hasOwnProperty.call(out, k)) this.fail('duplicate key');
      this.ws();
      if (this.t[this.i++] !== ':') this.fail('colon');
      out[k] = this.value(); // a lenient read keeps the last value, as serde_json does
      this.ws();
      const c = this.t[this.i++];
      if (c === '}') return out;
      if (c !== ',') this.fail('object');
    }
  }
}

function firstObject(text, strict) {
  try {
    const v = new JsonReader(text, strict).value();
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Parsing (§5.0, §5.1–§5.6)
// ---------------------------------------------------------------------------

/** A base-10 string, no sign, no leading zeros ("0" allowed). */
export function decimal(s) {
  if (typeof s !== 'string' || !/^(0|[1-9][0-9]*)$/.test(s)) return null;
  const n = BigInt(s);
  return n > U128 ? null : n;
}

const canonicalDigits = (s) => /^(0|[1-9][0-9]*)$/.test(s);
const blockTx = (g) => {
  const p = g.split(':');
  return p.length === 2 && canonicalDigits(p[0]) && canonicalDigits(p[1]) && BigInt(p[0]) < 2n ** 64n && BigInt(p[1]) < 2n ** 32n;
};
const txidHex = (g) => /^[0-9a-f]{64}$/.test(g);
const inscriptionId = (g) => {
  const i = g.indexOf('i');
  if (i < 0) return false;
  const n = g.slice(i + 1);
  return txidHex(g.slice(0, i)) && canonicalDigits(n) && BigInt(n) < 2n ** 32n;
};

/** §3: `{protocol}:{genesis}` with the genesis lowercased, or null. */
export function assetId(protocol, genesis) {
  if (typeof genesis !== 'string') return null;
  const g = genesis.toLowerCase();
  const ok = {
    doge: () => g === 'native',
    dune: () => blockTx(g),
    drc20: () => inscriptionId(g),
    dt: () => blockTx(g) || txidHex(g) || inscriptionId(g),
    bones: () => blockTx(g) && !g.startsWith('0:'),
  }[protocol];
  return ok && ok() ? `${protocol}:${g}` : null;
}

function legOf(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (typeof v.protocol !== 'string') return null;
  const id = assetId(v.protocol, v.genesis);
  if (!id) return null;
  if ('tick' in v && typeof v.tick !== 'string') return null;
  return id;
}

/** §5.1 pool id. */
export function poolId(vaultAddress, token, feeTier) {
  const [a, b] = [DOGE_ID, token].sort();
  return `${vaultAddress}/${a}~${b}/${feeTier}`;
}

const str = (o, k) => (typeof o[k] === 'string' ? o[k] : null);
const num = (o, k) => decimal(o[k]);
const numOr = (o, k, d) => (k in o ? decimal(o[k]) : d);

function opFrom(o) {
  switch (str(o, 'op')) {
    case 'create-pool': {
      const a0 = legOf(o.asset0), a1 = legOf(o.asset1);
      if (!a0 || !a1) return null;
      const d0 = a0 === DOGE_ID, d1 = a1 === DOGE_ID;
      if (d0 === d1) return null;
      const token = d0 ? a1 : a0;
      const vault = vaultFrom(o.vault);
      if (!vault) return null;
      const feeTier = num(o, 'fee_tier');
      if (feeTier !== 30n && feeTier !== 100n) return null;
      const deliveryFee = num(o, 'delivery_fee');
      if (deliveryFee === null || deliveryFee > MAX_DELIVERY_FEE) return null;
      const creatorFeeBps = numOr(o, 'creator_fee_bps', 0n);
      if (creatorFeeBps === null || creatorFeeBps > MAX_CREATOR_FEE_BPS) return null;
      let creator = null;
      if (creatorFeeBps > 0n) {
        creator = str(o, 'creator');
        if (creator === null) return null;
      }
      return { op: 'create-pool', token, vault, feeTier, deliveryFee, creatorFeeBps, creator };
    }
    case 'add-liquidity': {
      const r = { op: 'add-liquidity', pool: str(o, 'pool'), doge: num(o, 'doge'), token: num(o, 'token'),
        minDoge: numOr(o, 'min_doge', 0n), minToken: numOr(o, 'min_token', 0n), addr: str(o, 'addr') };
      return Object.values(r).includes(null) ? null : r;
    }
    case 'swap': {
      const pay = str(o, 'pay');
      if (pay !== 'doge' && pay !== 'token') return null;
      const r = { op: 'swap', pool: str(o, 'pool'), payDoge: pay === 'doge', amt: num(o, 'amt'), minOut: num(o, 'min_out'), addr: str(o, 'addr') };
      return Object.values(r).includes(null) ? null : r;
    }
    case 'remove-liquidity': {
      const r = { op: 'remove-liquidity', pool: str(o, 'pool'), shares: num(o, 'shares'),
        minDoge: numOr(o, 'min_doge', 0n), minToken: numOr(o, 'min_token', 0n), addr: str(o, 'addr') };
      return Object.values(r).includes(null) ? null : r;
    }
    case 'refund': {
      const r = { op: 'refund', vault: str(o, 'vault'), asset: str(o, 'asset'), addr: str(o, 'addr') };
      return Object.values(r).includes(null) ? null : r;
    }
    default:
      return null;
  }
}

const isDxdV2 = (o) => typeof o.p === 'string' && o.p.toLowerCase() === 'dxd' && o.v === '2';

/**
 * §5.0: parse an inscription body (a string).
 * Returns `{ kind: 'op', op }`, `{ kind: 'malformed', pool, addr }` or `{ kind: 'none' }`.
 */
export function parseBody(body) {
  const start = body.indexOf('{');
  if (start < 0) return { kind: 'none' };
  const text = body.slice(start);
  const strict = firstObject(text, true);
  const malformed = (o) => ({ kind: 'malformed', pool: str(o, 'pool'), addr: str(o, 'addr') });
  if (strict) {
    if (!isDxdV2(strict)) return { kind: 'none' };
    const op = opFrom(strict);
    return op ? { kind: 'op', op } : malformed(strict);
  }
  const lenient = firstObject(text, false);
  if (!lenient || !isDxdV2(lenient)) return { kind: 'none' };
  return malformed(lenient);
}

// ---------------------------------------------------------------------------
// Curve (§6). Every division floors. A result above 2^128 − 1 fails, as in a u128 indexer.
// ---------------------------------------------------------------------------

const mulDiv = (a, b, c) => {
  if (c === 0n) return null;
  const r = (a * b) / c;
  return r > U128 ? null : r;
};

export function isqrt(n) {
  if (n < 2n) return n;
  let x = n, y = (x + 1n) / 2n;
  while (y < x) { x = y; y = (x + n / x) / 2n; }
  return x;
}

/** §6.2. Null if the deposit mints nothing. */
export function addLiquidity(rd, rt, total, doge, token) {
  if (total === 0n) {
    const after = isqrt(doge * token);
    if (after <= MIN_LIQUIDITY) return null;
    return { usedDoge: doge, usedToken: token, minted: after - MIN_LIQUIDITY, totalAfter: after };
  }
  if (rd === 0n || rt === 0n) return null;
  const optT = mulDiv(doge, rt, rd);
  if (optT === null) return null;
  let usedDoge, usedToken;
  if (optT <= token) { usedDoge = doge; usedToken = optT; } else {
    usedDoge = mulDiv(token, rd, rt);
    if (usedDoge === null) return null;
    usedToken = token;
  }
  const byD = mulDiv(usedDoge, total, rd), byT = mulDiv(usedToken, total, rt);
  if (byD === null || byT === null) return null;
  const minted = byD < byT ? byD : byT;
  if (minted === 0n || total + minted > U128) return null;
  return { usedDoge, usedToken, minted, totalAfter: total + minted };
}

/** §6.3. Null if the swap cannot be quoted. */
export function swapQuote(rd, rt, payDoge, amt, feeTier, creatorBps) {
  if (amt === 0n || rd === 0n || rt === 0n || feeTier >= F) return null;
  const kIn = mulDiv(amt, F - feeTier, F);
  const [rIn, rOut] = payDoge ? [rd, rt] : [rt, rd];
  if (kIn === null || rIn + kIn > U128) return null;
  const out = mulDiv(kIn, rOut, rIn + kIn);
  if (out === null || out >= rOut) return null;
  const skimBps = VENUE_BPS + creatorBps;
  if (payDoge) {
    const skim = mulDiv(amt, skimBps, F), venue = mulDiv(amt, VENUE_BPS, F);
    if (skim === null || venue === null || skim > amt) return null;
    return { kIn, amountOut: out, venueFee: venue, creatorFee: skim - venue, reserveDoge: rd + (amt - skim), reserveToken: rt - out };
  }
  const skim = mulDiv(out, skimBps, F), venue = mulDiv(out, VENUE_BPS, F);
  if (skim === null || venue === null || skim > out) return null;
  return { kIn, amountOut: out - skim, venueFee: venue, creatorFee: skim - venue, reserveDoge: rd - out, reserveToken: rt + amt };
}

/** §6.4. */
export function removeLiquidity(rd, rt, total, shares) {
  if (shares === 0n || shares > total) return null;
  return { doge: mulDiv(shares, rd, total), token: mulDiv(shares, rt, total) };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export function newState(activation = ACTIVATION_HEIGHT_MAINNET) {
  return {
    activation,
    vaults: new Map(), // address → { address, m, keys, p2sh }
    pools: new Map(), // id → pool
    shares: new Map(), // `${pool}|${owner}` → bigint
    credits: new Map(), // `${vault}|${depositor}|${asset}` → bigint
    obligations: [], // every obligation ever made, in creation order
    strays: [], // DOGE or tokens that reached a vault and are owed to no one (not in the digest)
  };
}

const get = (m, k) => m.get(k) ?? 0n;
const put = (m, k, v) => (v === 0n ? m.delete(k) : m.set(k, v));
const order = (h, i, n) => `${String(h).padStart(10, '0')}|${String(i).padStart(8, '0')}|${String(n).padStart(6, '0')}`;
const poolsAt = (s, vault) => [...s.pools.values()].filter((p) => p.vault === vault);
const poolHasAsset = (s, vault, asset) => poolsAt(s, vault).some((p) => p.token === asset);

/**
 * Index one block. `txs` in block order; each is
 *
 *   { txid, txIndex,
 *     signers:    [address],      // §4.2: addresses that signed some input (P2PKH <sig><key> or P2SH OP_0 <m sigs> <redeem>, SIGHASH_ALL)
 *     ops:        [body],         // inscription bodies revealed or completed in this tx, in inscription order
 *     outputs:    [{ addr, value, dunes: { "<block:tx>": "<amount>" }, inscription: true }],
 *     duneInputs: [{ owner, dunes: { "<block:tx>": "<amount>" } }],   // what the 0xD0 ledger took off each input, in input order
 *     treats:     [{ asset, amt, from, to }],                          // valid ÐogeTreats `t` moves
 *     drc20:      [{ asset, amount, from, to }] }                      // DRC-20 transfers completed in this tx
 *
 * Absent fields are empty. `value` and amounts are decimal strings or numbers.
 */
export function applyBlock(s, height, txs) {
  if (height < s.activation) return;
  const touched = new Set();
  for (const tx of txs) applyTx(s, height, tx, touched);
  // §6.5 creator fees, at the end of the block, pools in id order.
  let n = 0;
  for (const id of [...touched].sort()) {
    const p = s.pools.get(id);
    if (!p.creator || p.creatorAccrued < CREATOR_PAYOUT_MIN) continue;
    s.obligations.push({ id: `c${height}:${n}`, ord: order(height, BLOCK_END_TX_INDEX, n), vault: p.vault, recipient: p.creator,
      asset: DOGE_ID, amount: p.creatorAccrued, settled: 0n, reason: 'creator' });
    n++;
    p.creatorAccrued = 0n;
  }
}

const B = (v) => BigInt(v ?? 0);

function applyTx(s, height, tx, touched) {
  const outputs = (tx.outputs ?? []).map((o) => ({ ...o, value: B(o.value) }));
  const signersOf = new Set(tx.signers ?? []);
  // Vaults known before this transaction.
  const known = new Set(s.vaults.keys());
  const signed = [...known].filter((v) => signersOf.has(v)).sort();
  const paid = new Map();
  for (const o of outputs) if (known.has(o.addr)) paid.set(o.addr, (paid.get(o.addr) ?? 0n) + o.value);
  let n = 0;
  const owe = (vault, recipient, asset, amount, reason) => {
    if (amount === 0n) return;
    s.obligations.push({ id: `${tx.txid}:${n}`, ord: order(height, tx.txIndex, n), vault, recipient, asset, amount, settled: 0n, reason });
    n++;
  };
  // §5.7 with the dust floor: a DOGE refund below 0.001 Ð is not owed.
  const refund = (vault, addr, paidAmt, fee) => {
    const amt = paidAmt > fee ? paidAmt - fee : 0n;
    if (amt === 0n) return;
    if (amt < DUST) { s.strays.push({ txid: tx.txid, vault, asset: DOGE_ID, amount: amt, why: 'refund below dust' }); return; }
    owe(vault, addr, DOGE_ID, amt, 'refund');
  };
  const credit = (vault, who, asset, amt) => {
    if (amt === 0n) return;
    const k = `${vault}|${who}|${asset}`;
    s.credits.set(k, get(s.credits, k) + amt);
  };

  // §5.2 deposits (not in a vault transaction).
  const toVault = outputs.filter((o) => known.has(o.addr) && !signed.includes(o.addr));
  const duneArrived = new Map(); // `${vault}|${dune}` → amount
  for (const o of toVault) {
    for (const [d, a] of Object.entries(o.dunes ?? {})) {
      const k = `${o.addr}|${d}`;
      duneArrived.set(k, (duneArrived.get(k) ?? 0n) + B(a));
    }
  }
  for (const k of [...duneArrived.keys()].sort()) {
    const [vault, dune] = k.split('|');
    const asset = `dune:${dune}`;
    const amount = duneArrived.get(k);
    if (amount === 0n || !poolHasAsset(s, vault, asset)) continue;
    let left = amount;
    for (const inp of tx.duneInputs ?? []) {
      if (left === 0n) break;
      if (!inp.owner || inp.owner === vault) continue;
      const had = B(inp.dunes?.[dune]);
      const take = had < left ? had : left;
      if (take === 0n) continue;
      left -= take;
      credit(vault, inp.owner, asset, take);
    }
    if (left > 0n) s.strays.push({ txid: tx.txid, vault, asset, amount: left, why: 'no depositor' });
  }
  for (const m of tx.drc20 ?? []) {
    if (!known.has(m.to) || signed.includes(m.to) || m.from === m.to || !poolHasAsset(s, m.to, m.asset)) continue;
    credit(m.to, m.from, m.asset, B(m.amount));
  }
  for (const m of tx.treats ?? []) {
    const v = s.vaults.get(m.to);
    if (!v || v.p2sh || !known.has(m.to) || signed.includes(m.to) || m.from === m.to) continue;
    const asset = assetId('dt', m.asset);
    if (!asset || !poolHasAsset(s, m.to, asset)) continue;
    credit(m.to, m.from, asset, B(m.amt));
  }

  // §5.1–§5.7 ops, in inscription order.
  for (const body of tx.ops ?? []) {
    const parsed = parseBody(body);
    if (parsed.kind === 'none') continue;
    if (parsed.kind === 'op' && parsed.op.op === 'create-pool') { createPool(s, height, tx, signersOf, parsed.op); continue; }
    let vaultAddr, pool = null;
    if (parsed.kind === 'malformed' || parsed.op.op !== 'refund') {
      const pid = parsed.kind === 'malformed' ? parsed.pool : parsed.op.pool;
      pool = pid === null ? null : s.pools.get(pid);
      if (!pool) continue;
      vaultAddr = pool.vault;
    } else {
      if (!s.vaults.has(parsed.op.vault)) continue;
      vaultAddr = parsed.op.vault;
    }
    // A transaction signed by the vault is a vault transaction: only create-pool counts.
    if (signersOf.has(vaultAddr)) continue;
    // The first op that names the vault takes everything paid to it.
    const pay = paid.get(vaultAddr) ?? 0n;
    paid.set(vaultAddr, 0n);
    if (parsed.kind === 'malformed') {
      if (parsed.addr !== null && validAddress(parsed.addr, pool.token.startsWith('dt:'))) refund(vaultAddr, parsed.addr, pay, pool.deliveryFee);
      else if (pay > 0n) s.strays.push({ txid: tx.txid, vault: vaultAddr, asset: DOGE_ID, amount: pay, why: 'malformed, no refund address' });
      continue;
    }
    const op = parsed.op;
    if (op.op === 'refund') { refundOp(s, op, pay, refund, owe); continue; }
    const fee = pool.deliveryFee;
    if (!validAddress(op.addr, pool.token.startsWith('dt:'))) {
      if (pay > 0n) s.strays.push({ txid: tx.txid, vault: vaultAddr, asset: DOGE_ID, amount: pay, why: 'invalid addr' });
      continue;
    }
    const failed = () => refund(pool.vault, op.addr, pay, fee);
    const signedByAddr = signersOf.has(op.addr);
    if (op.op === 'add-liquidity') {
      const ck = `${pool.vault}|${op.addr}|${pool.token}`;
      const cr = get(s.credits, ck);
      if (!signedByAddr || pay < op.doge || cr < op.token) { failed(); continue; }
      const a = addLiquidity(pool.reserveDoge, pool.reserveToken, pool.totalShares, op.doge, op.token);
      if (!a || a.usedDoge < op.minDoge || a.usedToken < op.minToken) { failed(); continue; }
      pool.reserveDoge += a.usedDoge;
      pool.reserveToken += a.usedToken;
      pool.totalShares = a.totalAfter;
      const sk = `${pool.id}|${op.addr}`;
      put(s.shares, sk, get(s.shares, sk) + a.minted);
      put(s.credits, ck, cr - a.usedToken);
      refund(pool.vault, op.addr, pay - a.usedDoge, fee);
    } else if (op.op === 'swap') {
      const ck = `${pool.vault}|${op.addr}|${pool.token}`;
      const cr = op.payDoge ? 0n : get(s.credits, ck);
      if (op.payDoge ? pay < op.amt + fee : (!signedByAddr || cr < op.amt || pay < fee)) { failed(); continue; }
      const creatorBps = pool.creator ? pool.creatorFeeBps : 0n;
      const q = swapQuote(pool.reserveDoge, pool.reserveToken, op.payDoge, op.amt, pool.feeTier, creatorBps);
      // DOGE out below 0.001 Ð could never be paid: the swap fails.
      if (!q || q.amountOut === 0n || q.amountOut < op.minOut || (!op.payDoge && q.amountOut < DUST)) { failed(); continue; }
      pool.reserveDoge = q.reserveDoge;
      pool.reserveToken = q.reserveToken;
      pool.creatorAccrued += q.creatorFee;
      if (q.creatorFee > 0n) touched.add(pool.id);
      if (op.payDoge) {
        owe(pool.vault, op.addr, pool.token, q.amountOut, 'swap');
        refund(pool.vault, op.addr, pay - op.amt, fee);
      } else {
        put(s.credits, ck, cr - op.amt);
        owe(pool.vault, op.addr, DOGE_ID, q.amountOut, 'swap');
        refund(pool.vault, op.addr, pay, fee);
      }
    } else if (op.op === 'remove-liquidity') {
      const sk = `${pool.id}|${op.addr}`;
      const held = get(s.shares, sk);
      if (!signedByAddr || held < op.shares || pay < fee) { failed(); continue; }
      const r = removeLiquidity(pool.reserveDoge, pool.reserveToken, pool.totalShares, op.shares);
      if (!r || r.doge === null || r.token === null || r.doge < op.minDoge || r.token < op.minToken || (r.doge > 0n && r.doge < DUST)) { failed(); continue; }
      pool.reserveDoge -= r.doge;
      pool.reserveToken -= r.token;
      pool.totalShares -= op.shares;
      put(s.shares, sk, held - op.shares);
      owe(pool.vault, op.addr, DOGE_ID, r.doge, 'remove');
      owe(pool.vault, op.addr, pool.token, r.token, 'remove');
      refund(pool.vault, op.addr, pay, fee);
    }
  }

  // §9 deliveries. A transaction signed by two or more vaults delivers nothing.
  if (signed.length === 1) deliver(s, tx, outputs, signed[0]);

  function refundOp(s, op, pay, refundFn, oweFn) {
    const fees = poolsAt(s, op.vault).filter((p) => p.token === op.asset).map((p) => p.deliveryFee);
    if (fees.length === 0 || !validAddress(op.addr, op.asset.startsWith('dt:'))) {
      if (pay > 0n) s.strays.push({ txid: tx.txid, vault: op.vault, asset: DOGE_ID, amount: pay, why: 'refund op with no pool or bad addr' });
      return;
    }
    const fee = fees.reduce((a, b) => (b < a ? b : a));
    if (pay < fee) { refundFn(op.vault, op.addr, pay, fee); return; }
    const ck = `${op.vault}|${op.addr}|${op.asset}`;
    const cr = get(s.credits, ck);
    s.credits.delete(ck);
    oweFn(op.vault, op.addr, op.asset, cr, 'refund');
    refundFn(op.vault, op.addr, pay, fee);
  }
}

function createPool(s, height, tx, signersOf, c) {
  if (c.token.startsWith('dt:') && c.vault.p2sh) return; // a Treats leg needs a single-key vault
  if (c.token.startsWith('bones:')) return; // Bones pools are not active (§3)
  if (c.creator !== null && !validAddress(c.creator)) return;
  if (!signersOf.has(c.vault.address)) return; // §5.1: the vault signs its own pools
  const id = poolId(c.vault.address, c.token, c.feeTier);
  if (s.pools.has(id)) return; // the first valid create-pool wins
  if (!s.vaults.has(c.vault.address)) s.vaults.set(c.vault.address, { address: c.vault.address, m: c.vault.m, keys: c.vault.keys, p2sh: c.vault.p2sh });
  s.pools.set(id, { id, vault: c.vault.address, token: c.token, feeTier: c.feeTier, deliveryFee: c.deliveryFee,
    creatorFeeBps: c.creatorFeeBps, creator: c.creator, reserveDoge: 0n, reserveToken: 0n, totalShares: 0n, creatorAccrued: 0n });
}

/** §9: what each recipient received from vault `v` settles its open obligations, oldest first. */
function deliver(s, tx, outputs, v) {
  const got = []; // [who, asset, amount] in first-seen order
  const add = (who, asset, amt) => {
    if (amt === 0n) return;
    const g = got.find((x) => x[0] === who && x[1] === asset);
    if (g) g[2] += amt; else got.push([who, asset, amt]);
  };
  for (const o of outputs) {
    if (!o.addr || o.addr === v) continue;
    const dunes = Object.entries(o.dunes ?? {}).filter(([, a]) => B(a) > 0n);
    for (const [d, a] of dunes) add(o.addr, `dune:${d}`, B(a));
    if (dunes.length === 0 && !o.inscription) add(o.addr, DOGE_ID, o.value);
  }
  for (const m of tx.drc20 ?? []) if (m.from === v && m.to !== v) add(m.to, m.asset, B(m.amount));
  if (!s.vaults.get(v).p2sh) {
    for (const m of tx.treats ?? []) {
      const a = assetId('dt', m.asset);
      if (m.from === v && m.to !== v && a) add(m.to, a, B(m.amt));
    }
  }
  for (const [who, asset, amt] of got) {
    let left = amt;
    const open = s.obligations
      .filter((ob) => ob.vault === v && ob.recipient === who && ob.asset === asset && ob.settled < ob.amount)
      .sort((a, b) => (a.ord < b.ord ? -1 : a.ord > b.ord ? 1 : 0));
    for (const ob of open) {
      if (left === 0n) break;
      const rem = ob.amount - ob.settled;
      const take = rem < left ? rem : left;
      ob.settled += take;
      left -= take;
    }
    // Anything left over is a gift: it settles nothing and creates no credit.
  }
}

// ---------------------------------------------------------------------------
// Digest (API.md `GET /fingerprint`)
// ---------------------------------------------------------------------------

export const canonicalJson = (v) =>
  v === null ? 'null'
  : Array.isArray(v) ? `[${v.map(canonicalJson).join(',')}]`
  : typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`
  : JSON.stringify(typeof v === 'bigint' ? String(v) : v);

/** Fingerprint items: key → { vault, line }. */
export function stateItems(s) {
  const items = new Map();
  for (const p of s.pools.values()) {
    items.set(`pool|${p.id}`, { vault: p.vault, line: canonicalJson({ id: p.id, vault: p.vault, token: p.token,
      feeTierBps: String(p.feeTier), deliveryFee: String(p.deliveryFee), creatorFeeBps: String(p.creatorFeeBps), creator: p.creator,
      reserveDoge: String(p.reserveDoge), reserveToken: String(p.reserveToken), totalShares: String(p.totalShares), creatorAccrued: String(p.creatorAccrued) }) });
  }
  for (const [k, v] of s.shares) {
    const i = k.lastIndexOf('|');
    const pool = k.slice(0, i), owner = k.slice(i + 1);
    items.set(`share|${k}`, { vault: s.pools.get(pool).vault, line: canonicalJson({ pool, owner, shares: String(v) }) });
  }
  for (const [k, v] of s.credits) {
    const [vault, depositor, asset] = k.split('|');
    items.set(`credit|${k}`, { vault, line: canonicalJson({ vault, depositor, asset, amount: String(v) }) });
  }
  for (const ob of s.obligations) {
    if (ob.settled >= ob.amount) continue;
    items.set(`obligation|${ob.id}`, { vault: ob.vault, line: canonicalJson({ id: ob.id, vault: ob.vault, recipient: ob.recipient,
      asset: ob.asset, amount: String(ob.amount), settled: String(ob.settled) }) });
  }
  return items;
}

const digestOf = (lines) => createHash('sha256').update(lines.join('\n')).digest('hex');

/** sha256 over every pool, share, credit and open obligation, sorted by key. Pass `vault` for one vault's part. */
export function stateDigest(s, vault = null) {
  const items = stateItems(s);
  const keys = [...items.keys()].sort().filter((k) => vault === null || items.get(k).vault === vault);
  return digestOf(keys.map((k) => items.get(k).line));
}

/** A plain view of the state, for tests and debugging. Amounts are strings. */
export function stateDump(s) {
  const S = (v) => String(v);
  return {
    pools: Object.fromEntries([...s.pools.values()].map((p) => [p.id, { reserveDoge: S(p.reserveDoge), reserveToken: S(p.reserveToken),
      totalShares: S(p.totalShares), creatorAccrued: S(p.creatorAccrued) }])),
    shares: Object.fromEntries([...s.shares].map(([k, v]) => [k, S(v)])),
    credits: Object.fromEntries([...s.credits].map(([k, v]) => [k, S(v)])),
    obligations: s.obligations.map((o) => ({ id: o.id, recipient: o.recipient, asset: o.asset, amount: S(o.amount), settled: S(o.settled), reason: o.reason })),
  };
}
