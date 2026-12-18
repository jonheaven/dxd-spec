# ÐXÐ (DXD) specification

ÐXÐ, Dogecoin Xchange Dogecoin: swap tokens that live on Dogecoin for DOGE through constant-product pools on L1. The wire tag is `dxd`.

**Status:** Launch draft, wire version `2`.

**Activation:** height `H` = **6,510,000** on mainnet. On test networks an implementation picks its own `H`.

This is the only DXD. Earlier test bodies (`v` = `1`, or `p` = `pair-v1`) are not DXD and are ignored at every height.

The key words MUST, MUST NOT, SHOULD, and MAY are RFC 2119.

## 1. Model

A pool is two reserves and a share count. One reserve is DOGE, in koinu. The other is one fungible token: a Ðune, a ÐogeTreat, or a DRC-20. The product of the two reserves is the invariant.

The reserves sit at the pool's **vault**: an address named when the pool is created, controlled by one key or by an m-of-n multisig. The inscription is the order. The indexer is the book. Delivery is a later transaction signed by the vault.

Any number of operators can run pools. Each pool is bound to one vault for its whole life. Every indexer indexes every pool by the same rules, from chain data alone. No setting on an indexer changes a pool's state.

An indexer MUST NOT hold a vault key.

Graduated ÐLaunch coins do not become DXD pools. Their launch vault is their pool.

## 2. Trust

Dogecoin has no covenant. Whoever holds enough vault keys can move the vault's coins. DXD does not hide that. What it guarantees:

1. Reserves, credits, obligations and deliveries are derived from the chain alone. Two indexers that follow this spec agree on all of them.
2. A pool cannot be opened on a vault without the vault's signature (§5.1).
3. Every indexer can show what a vault owes next to what it holds (§10).
4. With a multisig vault, no single key holder can pay out. Each cosigner checks a payout against its own indexer before it signs (§8).

A vault SHOULD be a multisig whose keys are held by independent operators who each run their own indexer. Example: 2-of-3 across two venues and a cold key.

DXD trades DOGE against a token. Token-to-token trades with no custodian belong on [DRC2.0](https://github.com/jonheaven/drc2.0) (DogeSwap), not here.

## 3. Assets

| `protocol` | `genesis` | Reaches the vault by | Leaves the vault by | Vault types |
| --- | --- | --- | --- | --- |
| `doge` | `native` | an output to the vault in the op's own transaction | an ordinary output | any |
| `dune` | `block:tx` of a 0xD0 Ðune | an edict to a vault output | a dunestone edict from vault inputs | any |
| `drc20` | the deploy inscription id | a DRC-20 v1.1 transfer inscription sent to the vault | a transfer inscription sent from the vault | any |
| `dt` | the ÐogeTreats ÐA, `block:tx` | a `t` send whose recipient is the vault | a `t` send with the vault as sender | single key only |
| `bones` | the bone id `block:tx` (BONE is `1:0`) | bones the Bones ledger puts on a vault output | a keepsake (`OP_RETURN OP_14`) transfer from vault inputs | any |

The canonical id of an asset is `{protocol}:{genesis}`, with `genesis` lowercased.

A ÐogeTreats recipient MUST be P2PKH, and its sender is the `vin[0]` key. A multisig vault therefore cannot hold Treats. A pool with a `dt` leg MUST have a single-key vault.

Original `"D"` Dunes and Ðalkanes are not DXD assets.

`bones` is Bones (the Relics protocol on Dogecoin, bones-ord rules). Its ledger follows bones-ord: balances on outpoints, keepsakes in `OP_RETURN OP_14` outputs. The genesis is the bone id with no leading zeros and a block of at least 1, so BONE's canonical id is `bones:1:0`. Bones pools are **not active yet**; a later revision of this spec names their activation height. Until then a `bones` `create-pool` is ignored and bones that reach or leave a vault count for nothing. Bones-bearing vault coins are never plain DOGE, at every height (§8).

Token amounts are integers in the token's smallest unit: Ðune base units, DRC-20 `amt × 10^dec`, ÐogeTreats base units, Bones base units (8 decimals). DOGE amounts are koinu.

## 4. Vaults and signers

### 4.1 Vault

A vault is written as

```json
{"m":"2","keys":["02…","02…","03…"]}
```

- `keys` are 33-byte compressed public keys in lowercase hex. They MUST be distinct and sorted ascending, and there are 1 to 15 of them. Any other spelling is invalid, so each vault has exactly one way to be written.
- `m` is 1 to `n`, where `n` is the number of keys.
- `m` = `n` = 1: the vault is the P2PKH address of the key (version byte `0x1e`).
- Otherwise the redeem script is `OP_m <key 1> … <key n> OP_n OP_CHECKMULTISIG`, and the vault is its P2SH address (version byte `0x16`).

The **vault script** is the scriptPubKey of that address.

An operator SHOULD NOT reuse a vault address for anything else, such as a ÐLaunch vault. §8 rule 2 keeps a reused vault safe, but a shared address makes proof of reserves harder to read.

### 4.2 Signed by

A transaction is **signed by** address `A` when one of its inputs spends an output locked to `A`'s script and:

- for P2PKH, the scriptSig is exactly `<sig> <pubkey>`, `hash160(pubkey)` is `A`'s hash, and the last byte of `sig` is `0x01`;
- for P2SH, the scriptSig is `OP_0` followed by exactly `m` signatures and then the redeem script, the redeem script is a multisig of the form in §4.1 whose `hash160` is `A`'s hash, and the last byte of every signature is `0x01`.

Consensus has already checked the signatures. An indexer checks only this shape.

`0x01` is `SIGHASH_ALL`. A legacy `SIGHASH_ALL` signature commits to every input's outpoint. The inscription's input spends a P2SH commit whose hash commits to the body. So a signature on any other input of the reveal signs the body too.

### 4.3 Operator

Each vault key's P2PKH address MAY name its operator with an `OP_RETURN`:

```text
{"p":"vault","d":"pools.example.com"}
```

The transaction's `vin[0]` MUST be a P2PKH spend by that key, with `SIGHASH_ALL`. The payload uses the ÐogeTreats canonical wire: printable ASCII, no escapes, string values, exactly the keys `p` and `d`. `d` is a lowercase DNS name, or `""` to revoke. The latest attestation wins.

The domain answers at `https://<d>/.well-known/dogecoin-vaults.json` with `{"vaults":["D…","9…"]}`, listing its key addresses and the vaults those keys are in. A site shows "operated by" a domain only when the chain and the domain agree. For a multisig, it shows each key's domain and `m of n`.

## 5. Operations

### 5.0 Body

The body is JSON. Parsers MUST start at the first `{`.

- `p` MUST be `dxd`, compared case-insensitively. `v` MUST be the string `2`.
- Every numeric value MUST be a base-10 string with no sign and no leading zeros (`"0"` is allowed). JSON numbers are invalid, because parsers lose precision above 2^53.
- A body with a duplicate key is invalid. Unknown keys are ignored.
- `addr` is a P2PKH or P2SH address that receives what the op owes, in its exact base58 spelling. In a pool with a `dt` leg, `addr` MUST be P2PKH. An op whose `addr` is not valid does nothing and refunds nothing.
- Required fields are listed with each op. `creator_fee_bps`, `min_doge` and `min_token` MAY be omitted and then mean `0`. `fee_tier`, `delivery_fee` and `min_out` MUST be present.
- An op counts only if it is revealed at or above `H`. A multi-part inscription counts in the transaction that completes it. An inscription that lands in no output does not count.

**Paid** means the sum of the reveal transaction's outputs whose script is the pool's vault script. Only vaults known before the transaction count (a vault becomes known with its first `create-pool`). If one transaction reveals more than one op for the same vault, the first op in inscription order that names a known pool or vault at it takes all of it and the rest get `0`. It keeps it even if it then does nothing (an invalid `addr`, a `refund` with no pool for the asset): that DOGE is a stray.

A transaction that is signed by a pool's vault (§4.2) is a **vault transaction** for that pool. A vault transaction is never a deposit or a trade. In a vault transaction, only `create-pool` counts. This holds for a vault created earlier in the same transaction too.

**Dust floor.** No DOGE obligation is ever smaller than 100,000 koinu (0.001 Ð), because a smaller output never relays. A refund below it is not owed (the DOGE is a stray). A `swap` with `pay` = `token`, or a `remove-liquidity`, whose DOGE out is above 0 and below it fails.

### 5.1 `create-pool`

```json
{"p":"dxd","v":"2","op":"create-pool",
 "asset0":{"protocol":"doge","genesis":"native"},
 "asset1":{"protocol":"dune","genesis":"6324238:6","tick":"WUFF"},
 "vault":{"m":"2","keys":["…","…","…"]},
 "fee_tier":"30","delivery_fee":"50000000",
 "creator_fee_bps":"0"}
```

- Exactly one leg MUST be `doge`. `tick` is display only.
- `fee_tier` MUST be `30` or `100`, in basis points. It goes to liquidity providers.
- `delivery_fee` is in koinu, from 0 to 100,000,000 (1 Ð). The operator sets it to cover payout network fees (§5.7).
- `creator_fee_bps` is 0 to 100. If it is above 0, `creator` MUST be an address.
- The reveal transaction MUST be signed by the vault (§4.2). That is how a vault agrees to run the pool. Nobody can open a pool on someone else's vault.

The **pool id** is

```text
{vault address}/{canonical id A}~{canonical id B}/{fee_tier}
```

with the two canonical ids sorted lexicographically. Example: `9tSWmg73oVavHD65qRqUvpANzhcLt1fyGs/doge:native~dune:6324238:6/30`.

The first valid `create-pool` for an id wins, and later ones are ignored. Different vaults can each run a pool on the same pair.

Creating a pool moves no reserves.

### 5.2 Deposits

Tokens reach a vault under their own protocol's rules, before the op that uses them or in the same transaction. The indexer records a **credit** for each `(vault, depositor, asset)`.

- `dune`: the Ðunes the 0xD0 ledger puts on vault outputs in a transaction that is not a vault transaction. The amount is credited to the owners of the inputs that carried that Ðune, in input order, each up to what its own input carried. Any amount left over (for example, a mint straight to the vault) is credited to no one.
- `drc20`: a transfer inscription whose transfer completes to the vault. The depositor is the address the DRC-20 ledger debits.
- `dt`: a valid `t` send whose recipient is the vault. The depositor is the `t` sender.
- `bones`: what the Bones ledger nets to the vault address for that bone in a transaction that is not a vault transaction. The depositor is the one non-vault address whose net movement of that bone in the transaction is a spend. If no such address, or more than one, spent that bone in the transaction, the bones are a donation and are credited to no one. An indexer reads this from the Bones ledger's per-transaction events, so it does not depend on the inputs' outpoint rows still existing. A transaction that pays or is signed by a vault with a `bones` pool waits until the Bones ledger has indexed its block.

In the same transaction, deposits are processed before ops, so an op can spend a credit its own transaction made. A credit is shared by every pool at that vault that has the asset.

A deposit counts only at a vault known before the transaction, only in a transaction that vault did not sign, and only for an asset that some pool at that vault already has. Anything else that reaches a vault is a stray: it is credited to no one and never refunded by the indexer.

### 5.3 `add-liquidity`

```json
{"p":"dxd","v":"2","op":"add-liquidity","pool":"<id>",
 "doge":"5000000000","token":"60000000",
 "min_doge":"0","min_token":"0","addr":"D…"}
```

- The reveal MUST be signed by `addr`. `addr` owns the shares and the credit that is spent.
- Paid MUST be at least `doge`.
- `addr`'s credit for the token MUST be at least `token`.
- The amounts used follow §6.2. If they fall below `min_doge` or `min_token`, the op fails.
- The unused token stays as credit. Unused DOGE is refunded (§5.7).

### 5.4 `swap`

```json
{"p":"dxd","v":"2","op":"swap","pool":"<id>",
 "pay":"doge","amt":"1000000000","min_out":"9800000","addr":"D…"}
```

`pay` is `doge` or `token`, the side the user gives. `amt` is how much.

- `pay` = `doge`: paid MUST be at least `amt + delivery_fee`. No signature is needed.
- `pay` = `token`: the reveal MUST be signed by `addr`, `addr`'s credit MUST be at least `amt`, and paid MUST be at least `delivery_fee`.
- The quote follows §6.3. If `amount_out` is 0 or below `min_out`, the op fails. A failed swap spends no credit and refunds its DOGE (§5.7).
- On success, the indexer owes `addr` `amount_out` of the other side.

### 5.5 `remove-liquidity`

```json
{"p":"dxd","v":"2","op":"remove-liquidity","pool":"<id>",
 "shares":"4999999000","min_doge":"0","min_token":"0","addr":"D…"}
```

- The reveal MUST be signed by `addr`, and `addr` MUST hold at least `shares`.
- Paid MUST be at least `delivery_fee`.
- Out amounts follow §6.4. Below a minimum, the op fails.
- The indexer owes both amounts to `addr`.

### 5.6 `refund`

```json
{"p":"dxd","v":"2","op":"refund","vault":"9…","asset":"dune:6324238:6","addr":"D…"}
```

Paid MUST be at least `delivery_fee` of some pool at that vault that has the asset. If more than one pool qualifies, use the lowest `delivery_fee`. The indexer owes `addr` all of `addr`'s credit for the asset at that vault, and the credit becomes zero. No signature is needed, because the tokens go back only to their depositor.

### 5.7 Delivery fee and refunds

Every op that creates an obligation pays the pool's `delivery_fee` in DOGE on its reveal. The fee stays at the vault and pays the payout's network fee. It is never part of a reserve.

DOGE paid beyond what an op uses is refunded to `addr`, minus `delivery_fee` unless the op already paid it. A failed op refunds its paid amount minus `delivery_fee`. A refund of 0 or less creates nothing.

If a body has `p` = `dxd` and `v` = `2`, names a valid `pool` and `addr`, and still fails to parse, its paid amount is refunded the same way. Otherwise DOGE paid to a vault without a valid op is a **stray**. Strays stay with the vault.

## 6. Curve

`F = 10000`. `VENUE = 5`. All division floors.

### 6.1 Fees

| Fee | Rate | Goes to |
| --- | --- | --- |
| Swap | `fee_tier` | Liquidity providers. It stays in the reserves. |
| Venue | 5 bps | The vault's operators. It stays at the vault, outside the reserves. |
| Creator | `creator_fee_bps` | `creator`. It accrues on the pool (§6.5). |
| Delivery | `delivery_fee` | The vault's network-fee float. |

Venue and creator fees are always taken in DOGE.

### 6.2 Liquidity

First deposit into an empty pool, with `d` DOGE and `t` token:

```text
total_shares = isqrt(d · t)          MUST be greater than 1000
provider     = total_shares − 1000
```

The 1000 locked shares are counted in `total_shares` and belong to no one. This matches Uniswap V2's `MINIMUM_LIQUIDITY`.

A later deposit, with reserves `D` and `T` and total shares `S`:

```text
opt_t = doge · T / D
if opt_t ≤ token:  use (doge, opt_t)
else:              use (token · D / T, token)
minted = min(used_doge · S / D, used_token · S / T)     MUST be greater than 0
```

### 6.3 Swap

With input reserve `R_in` and output reserve `R_out`:

```text
k_in = amt · (F − fee_tier) / F
out  = k_in · R_out / (R_in + k_in)        MUST be less than R_out
skim_bps = VENUE + creator_fee_bps
```

`pay` = `doge`:

```text
skim       = amt · skim_bps / F
venue      = amt · VENUE / F
creator    = skim − venue
amount_out = out
R_doge    += amt − skim
R_token   −= out
```

`pay` = `token`:

```text
skim       = out · skim_bps / F
venue      = out · VENUE / F
creator    = skim − venue
amount_out = out − skim
R_token   += amt
R_doge    −= out
```

### 6.4 Remove

```text
doge_out  = shares · D / S
token_out = shares · T / S
```

### 6.5 Creator fee

Creator fees accrue on the pool in koinu. At the end of each block, for each pool whose creator fee grew in that block, in pool id order (byte order), if the accrued amount is at least 500,000,000 koinu (5 Ð), the indexer owes it all to `creator` and resets it to zero.

## 7. Obligations

An obligation is `(vault, recipient, asset, amount, settled)`. Obligations come from swaps, removals, refunds and creator fees. Each one is ordered by block height, then position in the block, then `n`, the order in which its transaction created it (counting from 0 across all ops of the transaction). Its id is `{txid}:{n}`. A creator-fee obligation has id `c{height}:{n}`, with `n` counting from 0 in the block, and sorts after every transaction of its block.

Within one op, obligations are created in this order: `swap` owes `amount_out`, then the DOGE refund; `remove-liquidity` owes DOGE, then the token, then the refund; `refund` owes the credit, then the DOGE refund.

Obligations are part of the indexed state. Every indexer MUST agree on them.

## 8. Signers

A signer is a vault key holder. These rules bind signers, not indexers.

1. Build a payout only from open obligations in your own indexer, and only once the transaction that created them has at least 3 confirmations.
2. Use only vault UTXOs as inputs. An input may carry nothing (plain DOGE) or only the asset being delivered. Never spend a UTXO that carries an inscription or any other token, except the DRC-20 transfer inscription being delivered. A UTXO that holds any bones is never plain DOGE, at every height: with no keepsake its bones would move to the first non-`OP_RETURN` output.
3. Outputs are the deliveries, vault change, and at most one `OP_RETURN`. A Ðune delivery is `vout0` dunestone, `vout1` recipient, `vout2` vault change. A Bones delivery is `vout0` keepsake with exactly one transfer of a non-zero amount of one bone to `vout1` and pointer `vout2` (no other field or flag), `vout1` recipient, `vout2` vault change, which gets the bones the inputs carry beyond the transfer. Its inputs carry only that bone and plain DOGE.
4. A cosigner MUST check every output against open obligations in its own indexer, and MUST refuse to sign if any output does not match one.
5. Never sign a second payout for an obligation while an earlier signed payout for it could still confirm.
6. A broadcast is not a delivery. A payout is done when it confirms and §9 matches it.

How cosigners pass a partially signed transaction to each other is outside this spec.

## 9. Delivery

In a vault transaction, what each recipient receives is matched against that recipient's open obligations at that vault for that asset, oldest first. An obligation can be settled in part. Anything beyond open obligations is a gift and creates no credit. Outputs to the vault itself are change and count for no one.

A transaction signed by two or more known vaults delivers nothing: signers never spend two vaults in one transaction.

This is **the vault that delivers** rule: an obligation is done only when a confirmed vault transaction shows it, never when a payout is built, signed or broadcast. An indexer never trusts an operator's word that it paid.

What a recipient receives:

- `doge`: the value of outputs to the recipient that carry no Ðunes, no bones and no inscription. The DOGE on a Ðune-carrying output is postage and settles nothing. A Bones output is one a keepsake transfer, claim or pointer names, or the first non-`OP_RETURN` output when there is no keepsake, in a transaction that moved bones.
- `bones`: what the Bones ledger nets to the recipient for that bone, counting no more in total than the vault's own net spend of that bone in the transaction.
- `dune`: what the 0xD0 ledger puts on the recipient's outputs in that transaction.
- `drc20`: the amount of a transfer inscription that completes from the vault to the recipient.
- `dt`: the amount of a valid `t` send from the vault to the recipient.

## 10. Proof of reserves

For each vault and asset, an indexer MUST expose:

- **held**: what the asset's own ledger shows at the vault script;
- **owed**: the reserves of every pool at the vault, plus open obligations, plus credits.

`held` minus `owed` is the vault's surplus: venue fees, delivery fees, strays, and the DOGE float. A site SHOULD warn when `held` is less than `owed`. [OPERATORS.md](OPERATORS.md) §4 says when a vault is marked late, stalled or insolvent.

## 10a. State order and reorgs

Per block, in block order, per transaction:

1. Which known vaults signed it (§4.2), and what it paid each known vault.
2. Deposits (§5.2).
3. Ops, in inscription order (§5.1–§5.7).
4. Deliveries (§9), if exactly one known vault signed it.

Then, at the end of the block, creator fees (§6.5). State inside a block is live: a later transaction sees every change an earlier one made.

On a reorg an indexer undoes the block's changes exactly: pools, shares, credits, obligations and settlements return to what they were before it. State is a function of the chain alone.

## 10b. Conformance

[reference/dxd.mjs](reference/dxd.mjs) is this spec in executable form and [vectors/conformance.json](vectors/conformance.json) decides disputes. `npm test` runs both, and also checks [vectors/v2.json](vectors/v2.json), which an independent script computes. The state digest is the API.md fingerprint (`stateDigest` in the reference). dogex runs the `parse` vectors against its real parser (`parse_matches_the_shared_vectors`); running the scenarios through its block engine is the next step (docs/IMPLEMENTERS.md §5). See [docs/IMPLEMENTERS.md](docs/IMPLEMENTERS.md).

## 11. Not in v2

- Transferring LP shares.
- NFT pools.
- Locked LP.
- A time-locked exit for liquidity providers if a vault goes dark.
- Routing through a DogeSwap pool.
