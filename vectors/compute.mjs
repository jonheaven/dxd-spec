// Computes the DXD v2 test vectors in v2.json (spec.md §4 vaults, §5.1 pool id, §6 curve,
// API.md fingerprint).
// Run: node vectors/compute.mjs > vectors/v2.json
// The keys are the public keys of private keys 1, 2 and 3. Never fund them.
import { createHash } from 'node:crypto';

const sha = (b) => createHash('sha256').update(b).digest();
const h160 = (b) => createHash('ripemd160').update(sha(b)).digest();
const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58check(ver, payload) {
  const raw = Buffer.concat([Buffer.from([ver]), payload]);
  const full = Buffer.concat([raw, sha(sha(raw)).subarray(0, 4)]);
  let n = BigInt('0x' + full.toString('hex'));
  let s = '';
  while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; }
  for (const byte of full) { if (byte === 0) s = '1' + s; else break; }
  return s;
}
const K = [
  '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
  '02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5',
  '02f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9',
];
function vault(m, keys) {
  const sorted = [...keys].sort();
  if (m === 1 && keys.length === 1) {
    const h = h160(Buffer.from(keys[0], 'hex'));
    return { type: 'p2pkh', hash160: h.toString('hex'), address: b58check(0x1e, h) };
  }
  const parts = [Buffer.from([0x50 + m])];
  for (const k of sorted) parts.push(Buffer.from([0x21]), Buffer.from(k, 'hex'));
  parts.push(Buffer.from([0x50 + sorted.length, 0xae]));
  const rs = Buffer.concat(parts);
  const h = h160(rs);
  return { type: 'p2sh', redeemScript: rs.toString('hex'), hash160: h.toString('hex'), address: b58check(0x16, h) };
}
const out = {};
out.vault_1of1 = vault(1, [K[0]]);
out.vault_2of3 = vault(2, [K[2], K[0], K[1]]);

const asset = (p, g) => `${p}:${g.toLowerCase()}`;
function poolId(vaultAddr, a, b, tier) {
  const [x, y] = [a, b].sort();
  return `${vaultAddr}/${x}~${y}/${tier}`;
}
out.pool_id = poolId(out.vault_2of3.address, asset('dune', '6324238:6'), asset('doge', 'native'), 30);

// Curve
const F = 10000n, VENUE = 5n, MIN = 1000n;
const isqrt = (n) => { if (n < 2n) return n; let x = n, y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n; } return x; };
function swapDogeIn(rd, rt, amt, tier, creator) {
  const k = amt * (F - tier) / F;
  const outT = k * rt / (rd + k);
  const skim = amt * (VENUE + creator) / F;
  const venue = amt * VENUE / F;
  return { amount_in_for_k: k, amount_out: outT, skim, venue_fee: venue, creator_fee: skim - venue,
    reserve_doge: rd + amt - skim, reserve_token: rt - outT };
}
function swapTokenIn(rd, rt, amt, tier, creator) {
  const k = amt * (F - tier) / F;
  const gross = k * rd / (rt + k);
  const skim = gross * (VENUE + creator) / F;
  const venue = gross * VENUE / F;
  return { amount_in_for_k: k, gross_out: gross, skim, venue_fee: venue, creator_fee: skim - venue,
    amount_out: gross - skim, reserve_doge: rd - gross, reserve_token: rt + amt };
}
function addFirst(a0, a1) {
  const gm = isqrt(a0 * a1);
  return { total_shares: gm, locked: MIN, provider_shares: gm - MIN };
}
function addMore(r0, r1, total, a0, a1) {
  const opt1 = a0 * r1 / r0;
  let u0, u1;
  if (opt1 <= a1) { u0 = a0; u1 = opt1; } else { u0 = a1 * r0 / r1; u1 = a1; }
  const l0 = u0 * total / r0, l1 = u1 * total / r1;
  const minted = l0 < l1 ? l0 : l1;
  return { used0: u0, used1: u1, refund0: a0 - u0, refund1: a1 - u1, minted };
}
function remove(r0, r1, total, l) {
  return { out0: l * r0 / total, out1: l * r1 / total };
}
const rd = 100_000_000_000n, rt = 1_000_000_000n;
out.add_first = { doge: rd, token: rt, ...addFirst(rd, rt) };
out.swap_doge_in = { reserve_doge: rd, reserve_token: rt, amount_in: 1_000_000_000n, fee_tier: 30n, creator_bps: 0n,
  result: swapDogeIn(rd, rt, 1_000_000_000n, 30n, 0n) };
out.swap_token_in = { reserve_doge: rd, reserve_token: rt, amount_in: 10_000_000n, fee_tier: 30n, creator_bps: 50n,
  result: swapTokenIn(rd, rt, 10_000_000n, 30n, 50n) };
const total = addFirst(rd, rt).total_shares;
out.add_more = { reserve0: rd, reserve1: rt, total, amt0: 5_000_000_000n, amt1: 60_000_000n,
  result: addMore(rd, rt, total, 5_000_000_000n, 60_000_000n) };
out.remove = { reserve0: rd, reserve1: rt, total, liquidity: 4_999_999_000n, result: remove(rd, rt, total, 4_999_999_000n) };

// API.md fingerprint: canonical JSON (keys sorted, no whitespace, numbers as strings),
// items sorted by key, joined by \n, sha256 hex. A vault's digest uses only its own items.
const canon = (v) =>
  v === null ? 'null'
  : Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
  : JSON.stringify(v);
const fpItems = {
  'pool|9VaultA/doge:native~dune:6400000:7/30': { vault: '9VaultA', item: { id: '9VaultA/doge:native~dune:6400000:7/30', vault: '9VaultA', token: 'dune:6400000:7', feeTierBps: '30', deliveryFee: '1000000', creatorFeeBps: '0', creator: null, reserveDoge: '1000000000', reserveToken: '5000', totalShares: '70710', creatorAccrued: '0' } },
  'share|9VaultA/doge:native~dune:6400000:7/30|DOwner': { vault: '9VaultA', item: { pool: '9VaultA/doge:native~dune:6400000:7/30', owner: 'DOwner', shares: '70710' } },
  'credit|9VaultA|DDepositor|doge:native': { vault: '9VaultA', item: { vault: '9VaultA', depositor: 'DDepositor', asset: 'doge:native', amount: '250000000' } },
  'pool|DVaultB/doge:native~bones:1:0/100': { vault: 'DVaultB', item: { id: 'DVaultB/doge:native~bones:1:0/100', vault: 'DVaultB', token: 'bones:1:0', feeTierBps: '100', deliveryFee: '2000000', creatorFeeBps: '25', creator: 'DCreator', reserveDoge: '500000000', reserveToken: '800000000', totalShares: '632455532', creatorAccrued: '1200' } },
  'obligation|aa:0': { vault: 'DVaultB', item: { id: 'aa:0', vault: 'DVaultB', recipient: 'DRecipient', asset: 'doge:native', amount: '100000000', settled: '40000000' } },
};
const digest = (keys) => createHash('sha256').update(keys.sort().map((k) => canon(fpItems[k].item)).join('\n')).digest('hex');
const allKeys = Object.keys(fpItems);
out.fingerprint = {
  items: Object.fromEntries(allKeys.sort().map((k) => [k, canon(fpItems[k].item)])),
  digest: digest([...allKeys]),
  empty: digest([]),
  vaults: Object.fromEntries(['9VaultA', 'DVaultB'].map((v) => [v, digest(allKeys.filter((k) => fpItems[k].vault === v))])),
};

console.log(JSON.stringify(out, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
