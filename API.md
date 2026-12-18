# ÐXÐ (DXD) indexer API

Every DXD indexer SHOULD serve this API, so that any site can read any operator's indexer and indexers can check each other. Paths are under `/api/dxd`. Amounts are base-10 strings. DOGE is in koinu. A pool id in a path is URL-encoded.

## Reads

### `GET /pools`

Query: `sort` (`tvl`, `volume24h`, `created`), `dir`, `search` (ticker or genesis), `vault`, `operator` (domain), `asset` (canonical id).

```json
{"pools": [Pool]}
```

`Pool`:

```json
{
  "id": "9tSW…/doge:native~dune:6324238:6/30",
  "createdHeight": 6510123,
  "inscriptionId": "…i0",
  "doge": {"canonicalId": "doge:native"},
  "token": {"canonicalId": "dune:6324238:6", "protocol": "dune", "genesis": "6324238:6", "tick": "WUFF", "decimals": 0},
  "reserveDoge": "100000000000",
  "reserveToken": "1000000000",
  "totalShares": "10000000000",
  "feeTierBps": 30,
  "venueFeeBps": 5,
  "creatorFeeBps": 0,
  "creator": null,
  "deliveryFee": "50000000",
  "vault": Vault,
  "health": Health,
  "volume24h": "0",
  "tvl": "200000000000"
}
```

`Vault`:

```json
{
  "address": "9tSW…",
  "m": 2,
  "n": 3,
  "redeemScript": "52…ae",
  "keys": [{"pubkey": "02…", "address": "D…", "domain": "pools.example.com", "domainConfirmed": true}]
}
```

`domain` is the latest on-chain attestation for that key, or `null`. `domainConfirmed` says whether the domain's `dogecoin-vaults.json` lists the key, as last fetched by this indexer. It is a hint, not chain state; sites SHOULD check the file themselves.

`Health` ([OPERATORS.md](OPERATORS.md) §4):

```json
{"solvent": true, "oldestOpenBlocks": 0, "status": "ok", "openObligations": 0}
```

### `GET /pools/{id}`

One `Pool`, plus `"recentSwaps"` (the last 50).

### `GET /quote`

Query: `pool`, `pay` (`doge` or `token`), `amt`. Returns spec §6.3 exactly:

```json
{"amountOut": "9871580", "priceImpactBps": 98, "swapFee": "3000000", "venueFee": "500000", "creatorFee": "0", "deliveryFee": "50000000", "pay": "doge", "payTotal": "1050000000"}
```

`payTotal` is what the reveal must pay to the vault: `amt` plus `deliveryFee` for a DOGE swap, `deliveryFee` alone for a token swap.

### `GET /vaults/{address}`

The vault, its pools, and proof of reserves per asset:

```json
{"vault": Vault, "pools": ["…"], "reserves": [{"asset": "doge:native", "held": "…", "owed": "…", "reserves": "…", "obligations": "…", "credits": "…"}], "health": Health}
```

### `GET /vaults/{address}/obligations`

Query: `status` (`open`, `settled`, `all`), `recipient`, `limit`. Oldest first.

```json
{"obligations": [{"id": "<txid>:<n>", "recipient": "D…", "asset": "doge:native", "amount": "…", "settled": "…", "reason": "swap", "height": 6510200, "pool": "…"}]}
```

### `GET /vaults/{address}/utxos`

Every unspent output at the vault, whenever it was created, and what it carries. Signers check a packet's `inputs[].carries` against their own indexer's answer here instead of trusting the packet. `404` if the address is not a vault.

```json
{"vault": "D…", "height": 6510300, "seeded": true, "heldDoge": "<koinu>",
 "utxos": [{"outpoint": "<txid>:<vout>", "value": "<koinu>", "carries": [{"asset": "drc20:<deploy id>", "amount": "…"}],
            "plain": false, "treatsLock": false, "source": "indexed"}]}
```

`plain` is true when the output carries no Ðune, inscription or Treats lock. `source` is `indexed` (seen by the indexer) or `seed` (found at the address when it became a vault; not consensus state, re-checked with the node before use).

### `GET /credits/{address}`

Deposits not yet used, per vault and asset.

### `GET /portfolio/positions?address=` · `GET /portfolio/swaps?address=` · `GET /portfolio/stats?address=`

LP shares, swaps and totals for one address.

### `GET /operators`

Every attested key the indexer knows: `{"keys": [{"address": "D…", "domain": "…", "height": …}]}`.

### `GET /fingerprint`

Query: `height` (default: the indexer's tip), `vault` (optional).

```json
{"height": 6510300, "tip": 6510302, "digest": "<sha256 hex>", "pools": 3, "openObligations": 2}
```

`digest` is `sha256` (hex, byte order as hashed) over every pool, share balance, credit and open obligation after block `height`.

- **Items.** Each item is its canonical JSON: object keys sorted, no whitespace, every number a string, and a missing `creator` as `null`.
- **Order.** The items are sorted by the keys below and joined with `\n`. The keys order the items; they are not hashed.
- **Empty state.** With no items, the digest is `sha256("")` = `e3b0c442…b855`.

| Key | JSON fields |
| --- | --- |
| `pool\|{id}` | `creator`, `creatorAccrued`, `creatorFeeBps`, `deliveryFee`, `feeTierBps`, `id`, `reserveDoge`, `reserveToken`, `token`, `totalShares`, `vault` |
| `share\|{pool}\|{owner}` | `owner`, `pool`, `shares` |
| `credit\|{vault}\|{depositor}\|{asset}` | `amount`, `asset`, `depositor`, `vault` |
| `obligation\|{id}` | `amount`, `asset`, `id`, `recipient`, `settled`, `vault` |

Share rows with zero shares and fully settled obligations are not items.

**Per vault.** With `vault`, the digest is the same hash over that vault's items only:
- its pools;
- the shares of those pools;
- the credits at it;
- the open obligations it owes.

A cosigner only needs to agree with the other cosigners on the vaults it signs for. An indexer that does not index every asset can still check those vaults, as long as it indexes the assets they hold. A vault with no items has the empty digest.

**History.** An indexer SHOULD answer any `height` up to its tip. Two indexers rarely sit at the same tip, so they compare at a height both have passed. An indexer can record the fingerprint after every block that changes DXD state and serve the latest record at or below `height`. An indexer MAY serve only its tip, and answer any other `height` with `400` and its tip height.

Two indexers that follow the spec report the same digest at the same height. Test vector: `vectors/v2.json` → `fingerprint` (the items, the whole digest, the empty digest and each vault's digest).

## Writes

### `POST /payouts/prepare`

Body: `{"vault": "9tSW…", "limit": 20}`. Builds an unsigned payout under spec §8 for that vault's oldest payable obligations. The indexer holds no key.

```json
{"packet": "dxdcosign1:…", "needsTransferInscription": [], "drc20LaneOff": false}
```

`packet` is a co-sign packet ([COSIGN.md](COSIGN.md)) with `purpose` = `payout`, or `null` when nothing can be paid now. The oldest buildable obligation picks the kind:

| Kind | Layout |
| --- | --- |
| DOGE | plain vault inputs; one output per recipient (up to `limit`, oldest first); vault change last |
| Ðune | plain + Ðune-carrying vault inputs; vout0 dunestone with its pointer at the vault change; vout1 the recipient; vout2 vault change |
| `dt` | 1-of-1 vaults only. Plain vault inputs; vout0 `OP_RETURN` with the canonical Treats `t` op (`{"p":"dt","op":"t","t":"<lowercase tick>","a":"<int>","i":"<block:tx>"}`); vout1 the recipient (P2PKH), exactly 1,000,000 koinu; optional vout2 vault change |
| `drc20` | vin0 a vault UTXO whose only content is a DRC-20 transfer inscription for exactly the amount owed; vout0 the recipient, with vin0's value; more plain inputs pay the fee; optional vault change last; no `OP_RETURN` |

`dt` and `drc20` payouts each pay one obligation and are never batched.

A DRC-20 payout needs a transfer inscription at the vault first. Each payable DRC-20 obligation without one is listed, oldest first, and does not block other kinds (it does hold back later obligations to the same recipient for the same asset):

```json
{"vault": "D…", "tick": "wuff", "amt": "12.5", "obligation": "<id>", "asset": "drc20:<deploy id>", "amount": "<base units>"}
```

Anyone can then inscribe `{"p":"drc-20","op":"transfer","tick":…,"amt":…}` with the reveal output at the vault; the vault's balance backs it and no vault key is needed. An entry has an `error` string instead when it cannot be served (the vault's available balance is short, or the token is unknown, in which case `tick` and `amt` are `null`). `drc20LaneOff` is true when the indexer skipped DRC-20 obligations because it does not index DRC-20.

`409` with `{"error", "needsTransferInscription", "drc20LaneOff"}` when the chosen payout cannot be built.

### `POST /payouts/submit`

Body: `{"hex": "…"}`. The indexer decodes the signed transaction and refuses it unless every input is a vault UTXO, every output is an open obligation or vault change, and no input carries anything §8 forbids. Then it broadcasts through Dogecoin Core and returns `{"txid": "…"}`.

### `POST /tx/broadcast`

Body: `{"hex": "…"}`. A plain broadcast, used for `create-pool` reveals and attestations.
