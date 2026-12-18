# ÐXÐ (DXD) co-sign packet

A multisig vault needs `m` signers to sign one transaction. Dogecoin has no PSBT standard in Core, so DXD tools pass this packet between signers: copied and pasted, or relayed by a site. Every tool that signs for a DXD vault (a wallet, a web tool, an automated signer) MUST read and write it. A relay only stores and forwards packets: it never holds a key, and signers MUST NOT trust anything in a packet they did not check themselves.

## 1. Shape

The packet is JSON, base64url-encoded without padding, prefixed with `dxdcosign1:` when shown as text.

```json
{
  "v": 1,
  "purpose": "create-pool",
  "vault": {"m": "2", "keys": ["02…", "02…", "03…"]},
  "redeemScript": "5221…53ae",
  "tx": "0100000002…",
  "inputs": [
    {"index": 0, "prevout": "<txid>:<vout>", "value": "100000", "kind": "inscription", "scriptCode": "…", "scriptSig": "…"},
    {"index": 1, "prevout": "<txid>:<vout>", "value": "250000000", "kind": "vault"}
  ],
  "sigs": {"1": {"02…": "3044…01"}},
  "expect": [{"vout": 0, "address": "D…", "value": "100000", "note": "inscription"}],
  "note": "Open WUFF/DOGE pool"
}
```

- `purpose` is `create-pool`, `payout`, `attest` or `move`.
- `tx` is the unsigned transaction, legacy serialization, every scriptSig empty.
- `inputs` lists every input. `kind` is `vault` (signed by the vault's keys), `inscription` (the commit output of an inscription, already signed by its builder; `scriptSig` holds the full unlock), or `p2pkh` (`address` added; signed by that key, `scriptSig` holds it once signed).
- `sigs` maps an input index to signatures by public key. Every signature MUST end in `0x01` (`SIGHASH_ALL`).
- `expect` restates the outputs, so a signer can compare them with `tx` before signing. Each entry has `asset` (canonical id) and `amount` (token base units) for what it delivers. Vault change has `"note":"change"` and no `amount`.
- In a `payout`, each input also has `carries`: a list of `{"asset","amount"}` for every Ðune, DRC-20 transfer inscription or other inscription on that UTXO. An inscription with no token is `{"asset":"inscription:<id>","amount":"1"}`. A plain DOGE input has an empty list.
- A Ðune payout's dunestone MUST point at the vault-change output, so leftover Ðunes return to the vault.

`POST /api/dxd/payouts/prepare` returns `{"packet":"dxdcosign1:…"}`, or `{"packet":null}` when nothing is owed.

## 2. Signing

A signer MUST:

1. Decode `tx` and check that its outputs match `expect` exactly, and that each `vault` input's `prevout` is an output at the vault's address.
2. For `payout`: check every output against open obligations in its own indexer (spec §8 rule 4).
3. Sign each `vault` input with `SIGHASH_ALL`, using `redeemScript` as the script code, and add the signature under its own public key.

Signing order does not matter. A legacy signature for one input does not cover the other inputs' scriptSigs.

## 3. Finishing

When an input has `m` signatures, any holder of the packet can finish it:

```text
scriptSig = OP_0 <sig> … <sig> <redeemScript>
```

The signatures MUST be in the same order as their keys in `keys`, because `OP_CHECKMULTISIG` matches them in order. With every input finished, broadcast the transaction: `POST /api/dxd/payouts/submit` for a payout, `POST /api/dxd/tx/broadcast` for anything else.
