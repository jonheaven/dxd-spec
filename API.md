# DXD indexer API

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
  "token": {"canonicalId": "dune:6324238:6", "protocol": "dune", "genesis": "6324238:6", "tick": "WOW", "decimals": 0},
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
  "keys": [{"pubkey": "02…", "address": "D…", "domain": "doginals.lol", "domainConfirmed": true}]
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

### `GET /credits/{address}`

Deposits not yet used, per vault and asset.

### `GET /portfolio/positions?address=` · `GET /portfolio/swaps?address=` · `GET /portfolio/stats?address=`

LP shares, swaps and totals for one address.

### `GET /operators`

Every attested key the indexer knows: `{"keys": [{"address": "D…", "domain": "…", "height": …}]}`.

### `GET /fingerprint`

Query: `height` (default: the indexer's tip).

```json
{"height": 6510300, "digest": "<sha256 hex>", "pools": 3, "openObligations": 2}
```

`digest` is `sha256` (hex, byte order as hashed) over every pool, share balance, credit and open obligation. Each item is its canonical JSON: object keys sorted, no whitespace, every number a string. The items are sorted by the keys below and joined with `\n`. The keys order the items; they are not hashed.

| Key | JSON fields |
| --- | --- |
| `pool\|{id}` | `creator`, `creatorAccrued`, `creatorFeeBps`, `deliveryFee`, `feeTierBps`, `id`, `reserveDoge`, `reserveToken`, `token`, `totalShares`, `vault` |
| `share\|{pool}\|{owner}` | `owner`, `pool`, `shares` |
| `credit\|{vault}\|{depositor}\|{asset}` | `amount`, `asset`, `depositor`, `vault` |
| `obligation\|{id}` | `amount`, `asset`, `id`, `recipient`, `settled`, `vault` |

An indexer MAY serve only its tip, and answer any other `height` with `400` and its tip height. Two indexers that follow the spec report the same digest at the same height.

## Writes

### `POST /payouts/prepare`

Body: `{"vault": "9tSW…", "limit": 20}`. Builds an unsigned payout under spec §8 for that vault's oldest open obligations. The indexer holds no key. Returns a co-sign packet ([COSIGN.md](COSIGN.md)) with `purpose` = `payout`.

### `POST /payouts/submit`

Body: `{"hex": "…"}`. The indexer decodes the signed transaction and refuses it unless every input is a vault UTXO, every output is an open obligation or vault change, and no input carries anything §8 forbids. Then it broadcasts through Dogecoin Core and returns `{"txid": "…"}`.

### `POST /tx/broadcast`

Body: `{"hex": "…"}`. A plain broadcast, used for `create-pool` reveals and attestations.
