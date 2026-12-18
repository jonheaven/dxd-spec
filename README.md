# ÐXÐ (DXD)

**Dogecoin Xchange Dogecoin.** Swap anything that lives on Dogecoin (Ðunes, DRC-20, ÐogeTreats, Bones) for DOGE, on L1, through constant-product liquidity pools. Every token on Dogecoin lives on Ð, so every trade is Ð for Ð. The on-chain tag is plain ASCII `dxd`.

Any number of operators can run pools. The order is a Doginals inscription (`p:"dxd"`). The DOGE and the tokens sit at the pool's vault, which can be a single key or an m-of-n multisig. Every indexer updates the reserves from the chain alone. The vault's signers deliver the payout.

DXD is a venue with a hot vault. It is not a covenant: whoever holds enough vault keys can move the coins. What makes it checkable is that a pool can't open without its vault's signature, every indexer computes the same reserves and debts, every indexer shows what each vault owes next to what it holds, and in a multisig vault each cosigner checks a payout against its own indexer before signing.

Normative text: [spec.md](spec.md). Operators, verification and bad-actor defences: [OPERATORS.md](OPERATORS.md). Indexer API: [API.md](API.md). Multisig co-signing: [COSIGN.md](COSIGN.md). Executable reference: [reference/dxd.mjs](reference/dxd.mjs), checked by [vectors/conformance.json](vectors/conformance.json) and [vectors/v2.json](vectors/v2.json) (computed independently by [vectors/compute.mjs](vectors/compute.mjs)); run `npm test`. Building an indexer: [docs/IMPLEMENTERS.md](docs/IMPLEMENTERS.md).

Activation: mainnet block 6,510,000. Any indexer that implements spec.md and reproduces `vectors/v2.json` is a full peer (see [JOINING.md](JOINING.md)). There is no privileged indexer and no privileged site.

| | |
| --- | --- |
| Status | Launch draft. Earlier test bodies (`v` = `1`) are not DXD and are ignored. |
| Carrier | Doginals inscription, JSON body |
| Marker | `p` = `dxd`, `v` = `2` |
| Curve | `x·y = k` |
| Assets | DOGE against a Ðune, a DRC-20, a ÐogeTreat, or a Bone (Bones not active yet) |
| Vaults | Single key, or P2SH m-of-n multisig (single key for ÐogeTreats pools) |
| License | [CC0 1.0](LICENSE) (public domain) |

## Running pools on your own site

Step by step: [JOINING.md](JOINING.md).

1. Run an indexer that implements spec.md.
2. Choose vault keys. A multisig shared with another operator, plus a cold key, means no single server can drain a pool.
3. Name your keys on chain with `{"p":"vault","d":"<your domain>"}` and list them at `/.well-known/dogecoin-vaults.json`.
4. Open pools with `create-pool`, signed by the vault.
5. Run a signer, kept off the indexer host, that pays open obligations under spec.md §8.

Your pools and other operators' pools all show up in every indexer. You hold keys only for your own.
