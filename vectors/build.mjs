// Builds vectors/conformance.json: the scenarios below, with their expected state filled in by
// reference/dxd.mjs. Run: node vectors/build.mjs
//
// The scenarios (what happens) are written by hand. The expected numbers come from the
// reference and are checked three ways: the curve numbers equal vectors/v2.json (computed by an
// independent script), reference/dxd.test.mjs re-checks hand-written expectations for the key
// cases, and dogex runs every scenario through its real engine (`dxd_matches_the_shared_vectors`).
// Do not edit conformance.json by hand; change a scenario here and rebuild.

import { writeFileSync } from 'node:fs';
import { applyBlock, newState, p2pkhAddress, parseBody, stateDigest, stateDump, vaultFrom } from '../reference/dxd.mjs';

const K1 = '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
const K2 = '02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5';
const K3 = '02f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9';
// 4G and 5G: real keys, so an indexer test can build carol's and dave's signatures.
const K4 = '02e493dbf1c10d80f3581e4904930b1404cc6c13900ee0758474fa94abe8c4cd13';
const K5 = '022f8bde4d1a07209355b4a7250a5c5128e88b84bddc619ab7cba8d569b240efe4';

const A = {
  vaultOne: p2pkhAddress(K1), // 1-of-1 vault (key 1)
  vaultMulti: vaultFrom({ m: '2', keys: [K1, K2, K3] }).address, // 2-of-3 vault
  vaultTwo: vaultFrom({ m: '1', keys: [K3] }).address, // a second 1-of-1 vault (key 3)
  alice: p2pkhAddress(K2), // signs with key 2
  carol: p2pkhAddress(K4), // key 4
  dave: p2pkhAddress(K5), // key 5
};
const VONE = { m: '1', keys: [K1] };
const VMULTI = { m: '2', keys: [K1, K2, K3] };
const VTWO = { m: '1', keys: [K3] };
const H = 6_510_000;
const DUNE = '6400000:7';
const TREAT = '6496100:3';

const j = (o) => JSON.stringify(o);
const create = (vault, token, extra = {}) => j({ p: 'dxd', v: '2', op: 'create-pool', asset0: { protocol: 'doge', genesis: 'native' },
  asset1: token, vault, fee_tier: '30', delivery_fee: '1000000', ...extra });
const duneLeg = { protocol: 'dune', genesis: DUNE, tick: 'WUFF' };
const pid = (vault, token, tier = 30) => `${vault}/${['doge:native', token].sort().join('~')}/${tier}`;
const P1 = pid(A.vaultOne, `dune:${DUNE}`);
const PM = pid(A.vaultMulti, `dune:${DUNE}`, 100);
const PT = pid(A.vaultOne, `dt:${TREAT}`);
const add = (pool, doge, token, addr = A.alice, extra = {}) => j({ p: 'dxd', v: '2', op: 'add-liquidity', pool, doge, token, min_doge: '0', min_token: '0', addr, ...extra });
const swap = (pool, pay, amt, minOut, addr = A.alice) => j({ p: 'dxd', v: '2', op: 'swap', pool, pay, amt, min_out: minOut, addr });
const remove = (pool, shares, addr = A.alice) => j({ p: 'dxd', v: '2', op: 'remove-liquidity', pool, shares, min_doge: '0', min_token: '0', addr });
const refundOp = (vault, asset, addr = A.alice) => j({ p: 'dxd', v: '2', op: 'refund', vault, asset, addr });

// Blocks: [height, [tx, ...]]. txIndex defaults to position + 1.
const openP1 = [H, [{ txid: 'open', signers: [A.vaultOne], ops: [create(VONE, duneLeg)] }]];
// Alice deposits 1,000,000,000 WUFF (a Ðune edict to the vault) and adds 1000 Ð of liquidity.
const seedP1 = [H + 1, [{ txid: 'seed', signers: [A.alice], ops: [add(P1, '100000000000', '1000000000')],
  duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '1000000000' } }],
  outputs: [{ addr: A.vaultOne, value: '100001000000', dunes: { [DUNE]: '1000000000' } }] }]];

const scenarios = [
  { name: 'create-pool signed by its vault opens an empty pool', blocks: [openP1] },
  { name: 'create-pool not signed by the vault is ignored', blocks: [[H, [{ txid: 'x', signers: [A.alice], ops: [create(VONE, duneLeg)] }]]] },
  { name: 'the first create-pool for a pool id wins; a later one with another delivery fee is ignored',
    blocks: [openP1, [H + 1, [{ txid: 'again', signers: [A.vaultOne], ops: [create(VONE, duneLeg, { delivery_fee: '5000000' })] }]]] },
  { name: 'a ÐogeTreats pool on a multisig vault is ignored',
    blocks: [[H, [{ txid: 'x', signers: [A.vaultMulti], ops: [create(VMULTI, { protocol: 'dt', genesis: TREAT })] }]]] },
  { name: 'first liquidity: shares are isqrt(d·t), 1000 locked; DOGE paid beyond the deposit and the fee comes back',
    blocks: [openP1, [H + 1, [{ ...seedP1[1][0], outputs: [{ addr: A.vaultOne, value: '100101000000', dunes: { [DUNE]: '1000000000' } }] }]]] },
  { name: 'add-liquidity not signed by addr fails, refunds paid minus the delivery fee, and keeps the credit',
    blocks: [openP1, [H + 1, [{ ...seedP1[1][0], signers: [A.carol] }]]] },
  { name: 'a first deposit whose isqrt is not above 1000 fails and refunds',
    blocks: [openP1, [H + 1, [{ txid: 'tiny', signers: [A.alice], ops: [add(P1, '1000', '1000')],
      duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '1000' } }], outputs: [{ addr: A.vaultOne, value: '1001000', dunes: { [DUNE]: '1000' } }] }]]] },
  { name: 'swap DOGE for the token: the same numbers as v2.json swap_doge_in, overpay refunded',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'buy', ops: [swap(P1, 'doge', '1000000000', '9800000')], outputs: [{ addr: A.vaultOne, value: '1201000000' }] }]]] },
  { name: 'a swap below min_out does nothing and refunds paid minus the delivery fee',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'buy', ops: [swap(P1, 'doge', '1000000000', '9871581')], outputs: [{ addr: A.vaultOne, value: '1001000000' }] }]]] },
  { name: 'a swap that pays less than amt + delivery fee fails and refunds',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'buy', ops: [swap(P1, 'doge', '1000000000', '0')], outputs: [{ addr: A.vaultOne, value: '1000500000' }] }]]] },
  { name: 'two ops paying the same vault in one transaction: the first takes everything paid, the second gets 0',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'two', ops: [swap(P1, 'doge', '1000000000', '0'), swap(P1, 'doge', '1000000000', '0', A.carol)],
      outputs: [{ addr: A.vaultOne, value: '2002000000' }] }]]] },
  { name: 'same-block ordering: the second swap prices against reserves the first one moved',
    blocks: [openP1, seedP1, [H + 2, [
      { txid: 'first', txIndex: 4, ops: [swap(P1, 'doge', '1000000000', '0')], outputs: [{ addr: A.vaultOne, value: '1001000000' }] },
      { txid: 'second', txIndex: 9, ops: [swap(P1, 'doge', '1000000000', '0', A.carol)], outputs: [{ addr: A.vaultOne, value: '1001000000' }] },
    ]]] },
  { name: 'swap the token for DOGE from a credit made in the same transaction; creator fee accrues on the pool',
    blocks: [[H, [{ txid: 'open', signers: [A.vaultMulti], ops: [create(VMULTI, duneLeg, { fee_tier: '100', creator_fee_bps: '50', creator: A.dave })] }]],
      [H + 1, [{ txid: 'seed', signers: [A.alice], ops: [add(PM, '100000000000', '1000000000')],
        duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '1000000000' } }], outputs: [{ addr: A.vaultMulti, value: '100001000000', dunes: { [DUNE]: '1000000000' } }] }]],
      [H + 2, [{ txid: 'sell', signers: [A.alice], ops: [swap(PM, 'token', '10000000', '0')],
        duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '10000000' } }], outputs: [{ addr: A.vaultMulti, value: '1000000', dunes: { [DUNE]: '10000000' } }] }]]] },
  { name: 'creator fees are owed at the end of the block once they reach 5 Ð',
    blocks: [[H, [{ txid: 'open', signers: [A.vaultMulti], ops: [create(VMULTI, duneLeg, { fee_tier: '100', creator_fee_bps: '100', creator: A.dave })] }]],
      [H + 1, [{ txid: 'seed', signers: [A.alice], ops: [add(PM, '100000000000', '1000000000')],
        duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '1000000000' } }], outputs: [{ addr: A.vaultMulti, value: '100001000000', dunes: { [DUNE]: '1000000000' } }] }]],
      [H + 2, [{ txid: 'big', ops: [swap(PM, 'doge', '60000000000', '0', A.carol)], outputs: [{ addr: A.vaultMulti, value: '60001000000' }] }]]] },
  { name: 'remove-liquidity owes both sides and keeps the remaining shares',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'out', signers: [A.alice], ops: [remove(P1, '4999999000')], outputs: [{ addr: A.vaultOne, value: '1000000' }] }]]] },
  { name: 'a later deposit uses the pool ratio; the unused token stays as credit',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'more', signers: [A.alice], ops: [add(P1, '5000000000', '60000000')],
      duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '60000000' } }], outputs: [{ addr: A.vaultOne, value: '5001000000', dunes: { [DUNE]: '60000000' } }] }]]] },
  { name: 'refund op returns a depositor\u2019s whole credit',
    blocks: [openP1, [H + 1, [{ txid: 'dep', duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '777' } }], outputs: [{ addr: A.vaultOne, value: '100000', dunes: { [DUNE]: '777' } }] }]],
      [H + 2, [{ txid: 'back', ops: [refundOp(A.vaultOne, `dune:${DUNE}`)], outputs: [{ addr: A.vaultOne, value: '1000000' }] }]]] },
  { name: 'a deposit to a vault with no pool for that asset is credited to no one',
    blocks: [openP1, [H + 1, [{ txid: 'dep', duneInputs: [{ owner: A.alice, dunes: { '6400001:2': '500' } }], outputs: [{ addr: A.vaultOne, value: '100000', dunes: { '6400001:2': '500' } }] }]]] },
  { name: 'a deposit in the transaction that creates the pool is credited to no one (deposits run before ops)',
    blocks: [openP1, [H + 1, [{ txid: 'both', signers: [A.vaultTwo], ops: [create(VTWO, duneLeg)],
      duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '500' } }], outputs: [{ addr: A.vaultTwo, value: '100000', dunes: { [DUNE]: '500' } }] }]]] },
  { name: 'a Ðune deposit is credited to input owners in input order, each up to what it carried; a vault input counts for no one',
    blocks: [openP1, [H + 1, [{ txid: 'dep', duneInputs: [{ owner: A.carol, dunes: { [DUNE]: '300' } }, { owner: A.vaultOne, dunes: { [DUNE]: '1000' } }, { owner: A.alice, dunes: { [DUNE]: '900' } }],
      outputs: [{ addr: A.vaultOne, value: '100000', dunes: { [DUNE]: '1000' } }, { addr: A.alice, value: '100000', dunes: { [DUNE]: '1200' } }] }]]] },
  { name: 'ops in a transaction signed by the pool\u2019s vault do nothing (vault transaction)',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'self', signers: [A.vaultOne], ops: [swap(P1, 'doge', '1000000000', '0')], outputs: [{ addr: A.vaultOne, value: '1001000000' }] }]]] },
  { name: 'an op in the transaction that creates its vault is a vault transaction too',
    blocks: [[H, [{ txid: 'open', signers: [A.vaultOne, A.alice], ops: [create(VONE, duneLeg), add(P1, '100000000000', '1000000000')],
      duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '1000000000' } }], outputs: [{ addr: A.vaultOne, value: '100001000000', dunes: { [DUNE]: '1000000000' } }] }]]] },
  { name: 'a body with a duplicate key is malformed: paid minus the delivery fee is refunded',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'dup', ops: [`{"p":"dxd","v":"2","op":"swap","pool":"${P1}","pay":"doge","pay":"token","amt":"5","min_out":"0","addr":"${A.alice}"}`],
      outputs: [{ addr: A.vaultOne, value: '500000000' }] }]]] },
  { name: 'a JSON number makes the body malformed: refunded',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'n', ops: [`{"p":"dxd","v":"2","op":"swap","pool":"${P1}","pay":"doge","amt":100,"min_out":"0","addr":"${A.alice}"}`],
      outputs: [{ addr: A.vaultOne, value: '500000000' }] }]]] },
  { name: 'a v1 body is not DXD: DOGE paid with it stays with the vault, owed to no one',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'v1', ops: [`{"p":"dxd","v":"1","op":"swap","pool":"${P1}","pay":"doge","amt":"100","min_out":"0","addr":"${A.alice}"}`],
      outputs: [{ addr: A.vaultOne, value: '500000000' }] }]]] },
  { name: 'a refund below 0.001 Ð is not owed',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'low', ops: [swap(P1, 'doge', '1000000000', '0')], outputs: [{ addr: A.vaultOne, value: '1001050000' }] }]]] },
  { name: 'a token-for-DOGE swap whose DOGE out is below 0.001 Ð fails',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'crumb', signers: [A.alice], ops: [swap(P1, 'token', '5', '0')],
      duneInputs: [{ owner: A.alice, dunes: { [DUNE]: '5' } }], outputs: [{ addr: A.vaultOne, value: '1000000', dunes: { [DUNE]: '5' } }] }]]] },
  { name: 'below activation nothing happens',
    blocks: [[H - 1, [{ txid: 'early', signers: [A.vaultOne], ops: [create(VONE, duneLeg)] }]]] },
  { name: 'delivery: a vault payout of the exact amount settles the obligation',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'r', ops: [remove(P1, '1000000000')], signers: [A.alice], outputs: [{ addr: A.vaultOne, value: '1000000' }] }]],
      [H + 3, [{ txid: 'pay', signers: [A.vaultOne], outputs: [{ addr: A.alice, value: '10000000000' }, { addr: A.alice, value: '100000', dunes: { [DUNE]: '100000000' } }, { addr: A.vaultOne, value: '5' }] }]]] },
  { name: 'mis-delivery: short, wrong recipient and overpay. Short settles in part, wrong recipient settles nothing, the excess is a gift',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'r', ops: [remove(P1, '1000000000')], signers: [A.alice], outputs: [{ addr: A.vaultOne, value: '1000000' }] }]],
      [H + 3, [{ txid: 'pay', signers: [A.vaultOne], outputs: [{ addr: A.alice, value: '4000000000' }, { addr: A.carol, value: '6000000000' }, { addr: A.alice, value: '100000', dunes: { [DUNE]: '150000000' } }] }]]] },
  { name: 'mis-delivery: DOGE on a Ðune-carrying output is postage, not a DOGE delivery; a Ðune obligation is not settled by DOGE',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'r', ops: [remove(P1, '1000000000')], signers: [A.alice], outputs: [{ addr: A.vaultOne, value: '1000000' }] }]],
      [H + 3, [{ txid: 'pay', signers: [A.vaultOne], outputs: [{ addr: A.alice, value: '10000000000', dunes: { [DUNE]: '1' } }] }]]] },
  { name: 'delivery settles the oldest open obligation first',
    blocks: [openP1, seedP1, [H + 2, [
      { txid: 'r1', txIndex: 3, ops: [remove(P1, '1000000000')], signers: [A.alice], outputs: [{ addr: A.vaultOne, value: '1000000' }] },
      { txid: 'r2', txIndex: 5, ops: [remove(P1, '1000000000')], signers: [A.alice], outputs: [{ addr: A.vaultOne, value: '1000000' }] }]],
      [H + 3, [{ txid: 'pay', signers: [A.vaultOne], outputs: [{ addr: A.alice, value: '15000000000' }] }]]] },
  { name: 'a transaction signed by two vaults delivers nothing',
    blocks: [openP1, seedP1, [H + 2, [{ txid: 'r', ops: [remove(P1, '1000000000')], signers: [A.alice], outputs: [{ addr: A.vaultOne, value: '1000000' }] },
      { txid: 'open2', signers: [A.vaultTwo], ops: [create(VTWO, duneLeg)] }]],
      [H + 3, [{ txid: 'pay', signers: [A.vaultOne, A.vaultTwo], outputs: [{ addr: A.alice, value: '10000000000' }] }]]] },
  { name: 'ÐogeTreats pool: a `t` send to the vault is a deposit, and a `t` send from the vault is a delivery',
    blocks: [[H, [{ txid: 'open', signers: [A.vaultOne], ops: [create(VONE, { protocol: 'dt', genesis: TREAT })] }]],
      [H + 1, [{ txid: 'seed', signers: [A.alice], ops: [add(PT, '100000000000', '1000000000')], treats: [{ asset: TREAT, amt: '1000000000', from: A.alice, to: A.vaultOne }],
        outputs: [{ addr: A.vaultOne, value: '100001000000' }] }]],
      [H + 2, [{ txid: 'buy', ops: [swap(PT, 'doge', '1000000000', '0', A.carol)], outputs: [{ addr: A.vaultOne, value: '1001000000' }] }]],
      [H + 3, [{ txid: 'pay', signers: [A.vaultOne], treats: [{ asset: TREAT, amt: '9871580', from: A.vaultOne, to: A.carol }], outputs: [{ addr: A.carol, value: '1000000' }] }]]] },
  { name: 'a DRC-20 transfer that completes to the vault is a deposit by the debited address',
    blocks: [[H, [{ txid: 'open', signers: [A.vaultOne], ops: [create(VONE, { protocol: 'drc20', genesis: 'a'.repeat(64) + 'i0' })] }]],
      [H + 1, [{ txid: 'dep', drc20: [{ asset: `drc20:${'a'.repeat(64)}i0`, amount: '12500', from: A.alice, to: A.vaultOne }] }]]], dogex: false },
];

const parse = [
  { body: create(VONE, duneLeg), kind: 'op' },
  { body: 'text before the body ' + create(VONE, duneLeg), kind: 'op' },
  { body: create(VONE, duneLeg).replace('"dxd"', '"DXD"'), kind: 'op' },
  { body: create(VONE, duneLeg) + 'trailing bytes', kind: 'op' },
  { body: create(VONE, duneLeg, { fee_tier: '50' }), kind: 'malformed' },
  { body: create(VONE, duneLeg, { delivery_fee: '100000001' }), kind: 'malformed' },
  { body: create(VONE, duneLeg, { creator_fee_bps: '101', creator: A.dave }), kind: 'malformed' },
  { body: create(VONE, duneLeg, { creator_fee_bps: '10' }), kind: 'malformed' },
  { body: create({ m: '1', keys: [K2, K1] }, duneLeg), kind: 'malformed' },
  { body: create({ m: '2', keys: [K1, K1] }, duneLeg), kind: 'malformed' },
  { body: create(VONE, { protocol: 'dune', genesis: '06400000:7' }), kind: 'malformed' },
  { body: swap(P1, 'doge', '01', '0'), kind: 'malformed' },
  { body: swap(P1, 'both', '1', '0'), kind: 'malformed' },
  { body: `{"p":"dxd","v":2,"op":"swap"}`, kind: 'none' },
  { body: `{"p":"pair-v1","v":"2"}`, kind: 'none' },
  { body: 'no braces at all', kind: 'none' },
  { body: `{"p":"dxd","v":"2","op":"swap","pool":"x","pool":"y","addr":"${A.alice}"}`, kind: 'malformed', pool: 'y' },
];

const plain = (o) => JSON.parse(JSON.stringify(o, (_, v) => (typeof v === 'bigint' ? String(v) : v)));
const out = {
  note: 'DXD v2 conformance vectors. Each scenario is blocks of abstract transactions (see reference/dxd.mjs applyBlock): signers are the addresses that signed an input (spec §4.2), ops are inscription bodies, outputs are paid addresses with DOGE value in koinu and any Ðunes the 0xD0 ledger put on them, duneInputs/treats/drc20 are what those ledgers did in the transaction. txIndex defaults to the position in the block plus one. Obligation ids use the txid given here. `expect` is the whole state after the last block, and `digest` is the API.md fingerprint. Scenarios with "dogex": false are not run by the dogex port (it has no DRC-20 lane in its test harness).',
  addresses: A,
  keys: { K1, K2, K3, K4, K5 },
  // A malformed body carries the pool it names (null when none), for the §5.7 refund.
  parse: parse.map((p, i) => ({
    id: `DP-${String(i + 1).padStart(3, '0')}`,
    ...p,
    ...(p.kind === 'malformed' ? { pool: parseBody(p.body).pool ?? null } : {}),
  })),
  scenarios: [],
};
for (const p of out.parse) {
  const got = parseBody(p.body);
  if (got.kind !== p.kind) throw new Error(`${p.id}: ${got.kind} != ${p.kind}`);
  if (p.pool && got.pool !== p.pool) throw new Error(`${p.id}: pool`);
}
scenarios.forEach((sc, i) => {
  const s = newState();
  const blocks = sc.blocks.map(([height, txs]) => ({ height, txs: txs.map((t, k) => ({ txIndex: k + 1, ...t })) }));
  for (const b of blocks) applyBlock(s, b.height, b.txs);
  const dump = stateDump(s);
  out.scenarios.push({
    id: `DX-${String(i + 1).padStart(3, '0')}`,
    name: sc.name,
    ...(sc.dogex === false ? { dogex: false } : {}),
    blocks,
    expect: { ...plain(dump), strays: s.strays.length, digest: stateDigest(s) },
  });
});
writeFileSync(new URL('./conformance.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(`${out.parse.length} parse, ${out.scenarios.length} scenarios`);
