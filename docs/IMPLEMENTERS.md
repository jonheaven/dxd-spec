# Implementing ÐXÐ (DXD) v2

For indexer operators. The rules are in [spec.md](../spec.md); this is the order to build them in and the places that go wrong. Reference code is [`reference/dxd.mjs`](../reference/dxd.mjs) (about 700 lines, no dependencies). dogex (Rust) is the other implementation.

## 1. Build order

1. **Parse inscription bodies** (spec §5). Strict JSON for the op; last-key-wins only to find a malformed body's `pool` and `addr`. Run `vectors/conformance.json` → `parse` first.
2. **Derive vault addresses** (spec §4.1): P2PKH for 1-of-1, P2SH multisig over the sorted keys otherwise. `vectors/v2.json` → `vaults` has worked examples.
3. **Prove signers** (spec §4.2) from each input's scriptSig shape.
4. **Per transaction, in this order** (spec §10a): the vaults that signed it; DOGE paid to each known vault; deposits from the token ledgers (Ðunes, DRC-20, ÐogeTreats, Bones); ops in inscription order; deliveries if exactly one vault signed; then the vault's unspent outputs.
5. **At the end of the block**, creator-fee obligations in pool id order, then record the fingerprint.
6. **Store** pools, shares, credits and open obligations; undo a block's records on a reorg and replay.

## 2. The places that go wrong

- **The vault set changes inside a transaction.** `create-pool` can make a vault that later ops in the same transaction name. Check "did the vault sign" against the inputs, not against the set from before the transaction (vector `DX-022`).
- **Paid DOGE.** Only the first op that names a known vault gets the DOGE paid to it; the rest get nothing, and a void first op keeps it (strays).
- **Dust.** A refund under 0.001 Ð is not owed; a swap or removal that would owe DOGE under it fails and refunds. If you skip this, you owe debts nobody can pay and your fingerprint differs (vectors `DX-026`, `DX-027`).
- **Rounding.** Fee splits and `isqrt` for the first liquidity are exact integers. The hand-checked numbers in `reference/dxd.test.mjs` (`DX-008`, `DX-014`, `DX-030`) are good first targets.
- **Delivery matching.** Oldest first, per recipient and asset, partial settlement allowed, and nothing at all when two vaults signed (vector `DX-033`).

## 3. The vectors

Each scenario is blocks of abstract transactions: `signers` (addresses that signed an input), `ops` (inscription bodies), `outputs` (address, DOGE in koinu, Ðunes the ledger put there, inscription postage), and the token-ledger moves (`duneInputs`, `treats`, `drc20`). Obligation ids use the vector's `txid`. `expect` is the whole state after the last block plus `digest`. Scenarios marked `"dogex": false` need a DRC-20 lane.

To run them on a real indexer, build real transactions for the named addresses (the vector's `keys` give K1–K3; vault addresses are in `addresses`), map your txids back to the vector's names before computing the digest, and compare.

## 4. Proving two indexers agree

`GET /fingerprint` ([API.md](../API.md)): sha256 over every pool, share, credit and open obligation as canonical JSON. Publish `(height, digest)` and compare at a height both indexers have passed.

## 5. The dogex port

dogex runs the `parse` vectors against its real parser (`parse_matches_the_shared_vectors` in `src/dxd/parse.rs`) and every scenario not marked `"dogex": false` through its real block engine (`engine_matches_the_shared_vectors` in `src/indexer/updater/dxd.rs`). The engine test is a worked example of §3: it builds a real transaction per abstract one (dune-carrying inputs first, then one input per remaining signer; owners that did not sign get the same scriptSig shape with `SIGHASH_NONE`), feeds the token-ledger moves through the same hooks the other ledgers call, and maps txids back to the vector's names before the fingerprint.

## 6. Before you call it live

- Every vector passes.
- Your fingerprint matches dogex's at a height you can both check.
- You index from block **6,510,000**.
