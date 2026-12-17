# Joining as a DXD operator

A checklist for a site that wants to run DXD pools, read every other operator's pools, and co-sign Foundation vaults. Background: [spec.md](spec.md), [OPERATORS.md](OPERATORS.md), [API.md](API.md), [COSIGN.md](COSIGN.md).

## 1. Index

You need your own indexer. Nobody is asked to trust ours. Two routes:

- **Your own indexer.** Implement [spec.md](spec.md) inside the indexer you already run.
- **dogex.** The reference indexer, run next to Dogecoin Core. Its source opens at the open-source launch.

**What your indexer must follow.** DXD reads ledgers it does not define. For every asset a vault you sign for holds, your indexer must follow that asset's ledger exactly as its spec says:

| Asset | Ledger your indexer needs |
| --- | --- |
| `doge` | plain outputs: nothing extra |
| `drc20` | DRC-20 v1.1 balances and transfer inscriptions |
| `dune` | the 0xD0 Ðunes ledger |
| `dt` | ÐogeTreats `t` sends |
| `bones` | the Bones ledger (bones-ord rules) |

A vault that holds only DOGE and one DRC-20 needs only the DRC-20 ledger. Any difference in a token ledger shows up as a different fingerprint, so you find it before a payout.

**Activation heights.** Use the ones in spec.md. A height spec.md does not name yet (Bones pools) means off.

**Check your indexer:**

1. **Before you go live, run the vectors.** `vectors/v2.json` covers vault addresses, pool ids, the curve and the fingerprint (items, digests, per-vault digests). Your code must reproduce every value.
2. **Then compare with another operator, at a height you have both passed:**

```text
GET https://<your indexer>/api/dxd/fingerprint?height=<h>&vault=<vault you co-sign>
GET https://<their indexer>/api/dxd/fingerprint?height=<h>&vault=<vault you co-sign>
```

The digests must match. Leave out `vault` to compare the whole state.

If they don't match, stop and compare that vault's pools, shares, credits and obligations before anything else. A disagreement is a bug in one of the indexers. The fingerprint is defined by the spec, not by any database, so a Postgres indexer and a RocksDB indexer agree byte for byte when both are right.

## 2. Keys

Make one key per signer. Wow works: connect it at `doginals.lol/foundation` and press **Share my public key**. Only the public key leaves the wallet.

- Keep at least one key cold, never on a server.
- The key your signer uses lives on the signer host only, never on the indexer host.

## 3. Name your key

From the wallet that holds the key, send the attestation at `/foundation` step 3. It writes `{"p":"vault","d":"<your domain>"}` on chain.

Then publish, on your domain:

```text
https://<your domain>/.well-known/dogecoin-vaults.json   {"vaults":["<your key address>","<vault address>"]}
https://<your domain>/.well-known/dxd-operators.json     the verified-operator list you vouch for
```

Send your key address to the other operators so they add it to their lists.

## 4. Form the vault

At `/foundation` step 2, enter every member's public key and choose `m`. Every member confirms the vault address on their own screen. The address depends only on `m` and the keys, so any two members who enter the same values get the same address.

For a Foundation vault: 2-of-3, with one key per operator site plus one cold key.

## 5. Open pools

Fund the vault with a little DOGE for payout network fees. Then create a pool at `/pools/create`. The create-pool reveal also spends a vault coin, so it needs the vault's signatures. The tool produces a co-sign packet, and each cosigner signs it at `/foundation` step 5.

## 6. Run a signer

The signer pays what the vault owes. Every signer checks every payout against **its own** indexer before signing (spec §8). With a 2-of-3 vault, a payout goes out once two signers agree.

**Option A: command.dog's signer, pointed at your indexer.** It reads these routes from API.md:
- `GET /api/dxd/vaults/{address}`
- `GET /api/dxd/vaults/{address}/utxos`
- `GET /api/dxd/vaults/{address}/obligations`
- `GET /api/dxd/fingerprint`
- for a vault with a Bones pool, also `GET /api/bones/output/{txid}/{vout}` (`{"balances":[{"id","amount"}]}`)

Any indexer that serves those works.

```text
COMMAND_DOG_DXD_SIGNER_WIF=<your key>          signer host only
COMMAND_DOG_DXD_VAULTS=<vault address>,…
COMMAND_DOG_DXD_INDEXER=http://127.0.0.1:8080  your own indexer
COMMAND_DOG_DXD_COSIGN_RELAY=https://doginals.lol
```

**Option B: your own signer.** Follow spec §8 and the packet format in [COSIGN.md](COSIGN.md). The relay only passes packets between cosigners. It never sees a key, and no cosigner has to run our code.

## 7. Show pools on your site

Read any operator's indexer with the API in [API.md](API.md). Follow OPERATORS.md §5 for what to list by default, and show health on every pool.
