# Instructions for AI agents

You are working on, or building an indexer, wallet, signer or site for, ÐXÐ (DXD) v2: constant-product pools on Dogecoin L1, ordered by Doginals inscriptions (`"p":"dxd"`, `"v":"2"`), with assets held at operator vaults. Reserves and debts computed from these rules belong to real people.

## Ground truth

- `spec.md` is the prose. `reference/dxd.mjs` is the executable form (no dependencies). `vectors/conformance.json` (`parse`, `scenarios`) decides disputes. `vectors/v2.json` is a second, independent check of the curve, vault addresses and fingerprint. `npm test` must pass after every change; `npm run vectors` rebuilds `conformance.json` from `vectors/build.mjs`.
- dogex (`src/indexer/updater/dxd.rs`, `src/dxd/`) is the reference indexer. It runs the parse vectors and the scenarios through its real engine (`src/dxd/dxd_conformance.json`, keep it in sync).
- Mainnet activation is block **6,510,000**. Nothing before it is DXD.
- The state digest is the API.md fingerprint (`stateDigest` in the reference).

## Rules you must not get wrong

1. **Strict JSON.** A duplicate key or a bare number makes the body malformed. A malformed body still names a pool and an address for the refund, read last-key-wins.
2. **Signed by means proven.** An op that spends credit or shares must be signed by `addr` (spec §4.2). A pubkey that merely appears in a scriptSig proves nothing.
3. **A vault transaction is never a trade.** If the vault an op names signed any input, only `create-pool` counts. This holds for a vault that `create-pool` made earlier in the same transaction too.
4. **Paid DOGE goes to one op.** The first op in the transaction that names a known vault takes everything paid to that vault, and keeps it even if the op is void.
5. **The dust floor.** A DOGE amount under 0.001 Ð (100,000 koinu) is never owed: such a refund is a stray, a token→DOGE swap that would pay less fails, and a removal with some DOGE below it fails. An output that small never relays.
6. **Integer maths, exact rounding** (spec §6). Fees are taken with floor division in the order the spec gives; the curve uses `ceil` where the spec says so. Never use floats.
7. **Delivery is FIFO and only by a single vault.** A vault transaction settles open obligations oldest first, per (recipient, asset). A transaction signed by two or more vaults settles nothing. DOGE on a Ðune-carrying output is postage, not a DOGE delivery.
8. **Creator fees settle at the end of the block**, in pool id order, with obligation ids `c{height}:{n}`.
9. **State inside a block is live.** Every op prices against what the previous one left.

## Things that look like improvements and are not

- Being lenient in parsing (numbers, duplicate keys, extra spellings of an address).
- Letting a vault trade against its own pool, or settle a debt by saying it paid.
- Owing a refund below 0.001 Ð "because it is only fair". Nobody could pay it.
- Splitting a two-vault transaction's outputs between vaults by guesswork.
- Changing a rule without a vector that fails before and passes after.

## When you are unsure

Write a failing vector that shows the case, and stop. Do not pick a behaviour silently.
