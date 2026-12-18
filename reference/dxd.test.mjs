import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  addLiquidity, applyBlock, canonicalJson, newState, parseBody, poolId, removeLiquidity, stateDigest, stateDump, swapQuote, vaultFrom,
} from './dxd.mjs';

const vectors = JSON.parse(readFileSync(new URL('../vectors/conformance.json', import.meta.url), 'utf8'));
const v2 = JSON.parse(readFileSync(new URL('../vectors/v2.json', import.meta.url), 'utf8'));
const plain = (o) => JSON.parse(JSON.stringify(o, (_, v) => (typeof v === 'bigint' ? String(v) : v)));
const B = BigInt;

for (const v of vectors.parse) {
  test(`${v.id} parse: ${v.kind}`, () => {
    const got = parseBody(v.body);
    assert.equal(got.kind, v.kind, v.body);
    if (v.pool) assert.equal(got.pool, v.pool);
  });
}

function run(sc) {
  const s = newState();
  for (const b of sc.blocks) applyBlock(s, b.height, b.txs);
  return s;
}

for (const sc of vectors.scenarios) {
  test(`${sc.id} ${sc.name}`, () => {
    const s = run(sc);
    const dump = plain(stateDump(s));
    const { digest, strays, ...want } = sc.expect;
    assert.deepEqual(dump, want);
    assert.equal(s.strays.length, strays);
    assert.equal(stateDigest(s), digest);
  });
}

// v2.json was computed by an independent script (vectors/compute.mjs). The reference must agree.
test('v2.json: vault addresses and pool id', () => {
  const one = vaultFrom({ m: '1', keys: [vectors.keys.K1] });
  assert.equal(one.address, v2.vault_1of1.address);
  const two = vaultFrom({ m: '2', keys: [vectors.keys.K1, vectors.keys.K2, vectors.keys.K3] });
  assert.equal(two.address, v2.vault_2of3.address);
  assert.equal(two.redeemScript, v2.vault_2of3.redeemScript);
  assert.equal(poolId(two.address, 'dune:6324238:6', 30), v2.pool_id);
});

test('v2.json: curve', () => {
  const f = v2.add_first;
  const a = addLiquidity(0n, 0n, 0n, B(f.doge), B(f.token));
  assert.equal(String(a.totalAfter), f.total_shares);
  assert.equal(String(a.minted), f.provider_shares);
  const sd = v2.swap_doge_in;
  const q = swapQuote(B(sd.reserve_doge), B(sd.reserve_token), true, B(sd.amount_in), B(sd.fee_tier), B(sd.creator_bps));
  assert.equal(String(q.amountOut), sd.result.amount_out);
  assert.equal(String(q.reserveDoge), sd.result.reserve_doge);
  assert.equal(String(q.reserveToken), sd.result.reserve_token);
  const st = v2.swap_token_in;
  const r = swapQuote(B(st.reserve_doge), B(st.reserve_token), false, B(st.amount_in), B(st.fee_tier), B(st.creator_bps));
  assert.equal(String(r.amountOut), st.result.amount_out);
  assert.equal(String(r.venueFee), st.result.venue_fee);
  assert.equal(String(r.creatorFee), st.result.creator_fee);
  assert.equal(String(r.reserveDoge), st.result.reserve_doge);
  const am = v2.add_more;
  const m = addLiquidity(B(am.reserve0), B(am.reserve1), B(am.total), B(am.amt0), B(am.amt1));
  assert.equal(String(m.usedToken), am.result.used1);
  assert.equal(String(m.minted), am.result.minted);
  const rm = v2.remove;
  const o = removeLiquidity(B(rm.reserve0), B(rm.reserve1), B(rm.total), B(rm.liquidity));
  assert.equal(String(o.doge), rm.result.out0);
  assert.equal(String(o.token), rm.result.out1);
});

test('v2.json: canonical JSON of fingerprint items', () => {
  for (const line of Object.values(v2.fingerprint.items)) assert.equal(canonicalJson(JSON.parse(line)), line);
});

// Hand-written expectations for the cases that matter most, independent of the generated file.
test('hand check: DX-008 pays out the v2.json quote and refunds the overpay', () => {
  const sc = vectors.scenarios.find((x) => x.id === 'DX-008');
  const ob = plain(stateDump(run(sc))).obligations;
  assert.deepEqual(ob.map((o) => [o.asset.split(':')[0], o.amount, o.reason]), [['dune', '9871580', 'swap'], ['doge', '200000000', 'refund']]);
});

test('hand check: DX-030 short delivery settles in part, a wrong recipient settles nothing, excess is a gift', () => {
  const sc = vectors.scenarios.find((x) => x.id === 'DX-030');
  const ob = plain(stateDump(run(sc))).obligations;
  assert.deepEqual(ob.map((o) => o.settled), ['4000000000', '100000000']);
});

test('hand check: DX-014 creator fee 600,000,000 = 60,000,000,000 × 100 bps, owed at block end', () => {
  const sc = vectors.scenarios.find((x) => x.id === 'DX-014');
  const ob = plain(stateDump(run(sc))).obligations.find((o) => o.reason === 'creator');
  assert.equal(ob.amount, '600000000');
  assert.equal(ob.id, 'c6510002:0');
});

test('every scenario is deterministic: replaying gives the same digest', () => {
  for (const sc of vectors.scenarios) assert.equal(stateDigest(run(sc)), stateDigest(run(sc)));
});
