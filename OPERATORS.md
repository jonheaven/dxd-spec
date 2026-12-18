# ÐXÐ (DXD) operators

This file is guidance for sites and operators. It is not consensus: two indexers agree on pool state whatever any site decides to list. Normative pool rules are in [spec.md](spec.md).

## 1. What an operator is

An operator is a domain that holds one or more vault keys and says so on both sides:

1. On chain, each key's P2PKH address publishes `{"p":"vault","d":"<domain>"}` (spec §4.3).
2. On the web, `https://<domain>/.well-known/dogecoin-vaults.json` lists those key addresses and the vaults the keys are in.

Either side alone proves nothing. A site shows a key as "operated by <domain>" only when both agree.

## 2. Becoming an operator

1. Run an indexer that implements spec.md. Compare its `GET /api/dxd/fingerprint` with another operator's at the same height ([API.md](API.md)). Equal digests mean you agree.
2. Make a key for each signer. Keep it off the indexer host.
3. Attest each key's address on chain and publish `dogecoin-vaults.json`.
4. Form a vault. Prefer m-of-n with keys at different operators, plus a cold key (spec §2).
5. Open pools with `create-pool`, signed by the vault.
6. Run a signer under spec §8, and pay obligations promptly.

## 3. Verified operators

"Verified" is a site's choice, published so users can check it. A site that lists DXD pools SHOULD publish its list at

```text
https://<site>/.well-known/dxd-operators.json
```

```json
{
  "operators": [
    {"domain": "pools.example.com", "keys": ["D…"], "since": 6510000},
    {"domain": "dex.example.org", "keys": ["D…"], "since": 6510000}
  ]
}
```

`keys` pins the exact key addresses the site vouches for. If a domain attests a new key, it is not verified until the site adds it. Sites in a federation (§7) publish the same list.

## 4. Pool health

Every indexer computes these from chain data ([API.md](API.md) `health`):

| Signal | Meaning |
| --- | --- |
| `solvent` | For every asset, the vault holds at least what it owes (spec §10). |
| `oldestOpenBlocks` | Age of the oldest open obligation at the vault that has at least 3 confirmations. |
| `status` | `ok`; `late` if `oldestOpenBlocks` > 60 (about an hour); `stalled` if > 1440 (about a day); `insolvent` if not solvent. The worst one wins. |
| `cosigners` | How many distinct verified operator domains hold keys in the vault. |

## 5. What a site shows by default

A pool is **listed** when all of these hold:

- at least one of its vault's keys is held by a verified operator;
- `status` is `ok` or `late`;
- both reserves are above zero.

Everything else sits behind a "Show unverified pools" switch with a warning. A trade on an unlisted pool needs an explicit confirmation that names the vault and its status.

A pool that turns `stalled` or `insolvent` drops off the default lists at once, and its page says why.

Badges, best first:

1. **Federated multisig:** the vault's keys span two or more verified operators.
2. **Verified operator:** at least one key is held by a verified operator.
3. **Unverified.**

## 6. Bad actors and exploits

What the protocol already stops:

- **Impersonating a vault.** `create-pool` must be signed by the vault (spec §5.1), so nobody can open a pool that claims your vault.
- **Impersonating an operator.** "Operated by" needs both the on-chain attestation and the domain's own file.
- **Fake or look-alike tokens.** An asset is its protocol plus genesis, never its ticker. Sites MUST show the genesis and SHOULD warn when two pools share a ticker but not a genesis.
- **Unbounded fees.** `creator_fee_bps` is at most 100, and `delivery_fee` is at most 1 Ð.
- **Paying for nothing.** Every swap carries `min_out`. A quote below it does nothing and refunds.
- **Spending someone's deposit or shares.** Ops that spend credit or shares must be signed by the owner (spec §4.2).
- **Double payouts.** Signer rules (spec §8) and oldest-first delivery matching (spec §9).

What the protocol cannot stop, and what a site does about it:

| Risk | Site defence |
| --- | --- |
| An operator walks off with a vault. | Prefer multisig across operators. Show `solvent` and `oldestOpenBlocks` live. Drop pools that stall. |
| Thin pools that move a lot on one trade. | Show price impact. Warn above 5%, and require a confirmation above 15%. |
| Someone sees a swap in the mempool and trades ahead of it. | Default slippage 1%. Never build a swap with `min_out` = 0. |
| A token whose issuer can mint without limit. | Show the token's supply rules from its own protocol, and link the genesis. |

## 7. Federations

A federation is a set of operators who run their own indexers, publish the same verified list, and share keys in multisig vaults. Members:

- serve the same `dxd-operators.json`;
- compare fingerprints at least once a day, and investigate any difference before the next payout;
- hold the federation vaults' keys so that no member can pay out alone.

Forming one needs only members' public keys: the vault address depends on `m` and the sorted keys alone (spec §4.1), so every member can compute and confirm it independently. Members pass co-sign packets ([COSIGN.md](COSIGN.md)) by copy and paste or through any relay.

## 8. Proof of reserves, and what an indexer marks

Every indexer serves, per vault and asset, what the vault **holds** (the asset's own ledger at the vault script) next to what it **owes** (pool reserves, plus open obligations, plus credits), as spec §10 defines them ([API.md](API.md) `GET /vaults/{address}` → `reserves`). `held − owed` is the surplus: venue fees, delivery fees, strays and the DOGE float. For an honest vault it is never negative.

From those numbers and the obligation queue an indexer marks each vault, and every pool at it, with the worst of:

| Mark | When |
| --- | --- |
| `ok` | Solvent, and nothing owed for more than 60 blocks. |
| `late` | Oldest open obligation with at least 3 confirmations is more than 60 blocks old. |
| `stalled` | It is more than 1,440 blocks old. |
| `insolvent` | For some asset, `held` < `owed`. |
| `misbehaving` | Insolvent, or a vault transaction moved pool assets while settling none of the debts it could have paid. |

Settlement is only what the chain shows (spec §9). A vault transaction that pays the wrong address settles nothing, and its debts stay open. A transaction signed by two vaults settles nothing for either. The marks are guidance for sites; they change no pool state.

## 9. Why there is no covenant

A covenant would be a script that says "this coin may only be spent to pay the swapper". Dogecoin cannot say that: its script checks signatures, hashes and time locks, and has no way to look at the spending transaction (no `OP_CHECKTEMPLATEVERIFY`, no `OP_CAT`, no introspection). A time lock says "not before", never "only to". Getting introspection would need a soft fork, and DXD is designed to need none.

So a vault is custodial, and DXD puts the trust in **named** operators and makes their work checkable: a pool cannot open without its vault's signature; every indexer derives the same reserves and debts and proves it with one fingerprint; held against owed is public every block; a multisig cosigner refuses to sign a payout its own indexer does not agree with; and a bad vault is marked within the hour. Spread the keys across operators who do not trust each other and no single server can drain a pool.

## 10. Many operators per asset

A pool's id includes its vault and fee tier (spec §3), so any number of operators can run pools for the same token side by side, at their own vaults and their own fees. Nothing gives the first pool for a token any rights over later ones.

- Every indexer shows every pool. A site lists the healthy ones (§5) and may route a trade to whichever quotes best after fees.
- Liquidity providers pick the operator they trust; their shares are tied to that pool and that vault alone.
- An operator that stalls loses its listing, not the token's market: other pools for the same token keep trading.
- A token that graduated from a [ÐLaunch](https://github.com/jonheaven/dlaunch-spec) curve is an ordinary Ðune here. Its launch vault cannot also be a DXD vault (dlaunch-spec §10), so its DXD pools always sit somewhere else.
