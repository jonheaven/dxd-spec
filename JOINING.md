# Joining as a DXD operator

A checklist for a site that wants to run DXD pools, read every other operator's pools, and co-sign Foundation vaults. Background: [spec.md](spec.md), [OPERATORS.md](OPERATORS.md), [API.md](API.md), [COSIGN.md](COSIGN.md).

## 1. Index

Run an indexer that implements spec.md. The quickest route is [dogex](https://github.com/jonheaven/dogex) with Dogecoin Core next to it. Set the same activation heights as the other operators (`DOGEX_DXD_V2_HEIGHT`).

Check that you agree with another operator:

```text
GET https://<your indexer>/api/dxd/fingerprint?height=<h>
GET https://<their indexer>/api/dxd/fingerprint?height=<h>
```

The digests must match. If they don't, stop and compare pools, credits and obligations before anything else. A disagreement is a bug in one of the indexers.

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

The signer pays what the vault owes. command.dog's signer:

```text
COMMAND_DOG_DXD_SIGNER_WIF=<your key>          signer host only
COMMAND_DOG_DXD_VAULTS=<vault address>,…
COMMAND_DOG_DXD_INDEXER=http://127.0.0.1:8080  your own indexer
COMMAND_DOG_DXD_COSIGN_RELAY=https://doginals.lol
```

Each signer checks every payout against its own indexer before signing (spec §8). With a 2-of-3 vault, a payout goes out once two signers agree.

## 7. Show pools on your site

Read any operator's indexer with the API in [API.md](API.md). Follow OPERATORS.md §5 for what to list by default, and show health on every pool.
