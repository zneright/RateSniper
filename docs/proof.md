# Proof on Stellar testnet

Every step below is a real transaction from the live demo on 13 December 2026, read back from Stellar testnet. Click any hash to open it on stellar.expert.

| What | Address |
|---|---|
| Escrow contract | [`CB56ATJW533U64HB7UPKDRFI2MBOTTBFEBUPCJIWFYC4Y2WVZU4H7XA4`](https://stellar.expert/explorer/testnet/contract/CB56ATJW533U64HB7UPKDRFI2MBOTTBFEBUPCJIWFYC4Y2WVZU4H7XA4) |
| Fystack payout wallet (MPC, sandbox) | [`GCJU77Q6QT2NS7LZKULDAK4JQCEJYKW3FBL7XTOWIA2HE6ZGCLIZTPVM`](https://stellar.expert/explorer/testnet/account/GCJU77Q6QT2NS7LZKULDAK4JQCEJYKW3FBL7XTOWIA2HE6ZGCLIZTPVM) |
| Payout account that pays Gaian orders | [`GADF7H3PEWO6R3FHYRIFICIP4B3UTQFD7Z5KLLZ6YBDXLC3OF32SWGVG`](https://stellar.expert/explorer/testnet/account/GADF7H3PEWO6R3FHYRIFICIP4B3UTQFD7Z5KLLZ6YBDXLC3OF32SWGVG) |
| Server key that can only release or refund | [`GDKBMABP5OY2PC7PLCZO2GVJZGJBXF2DVBXGJF6KPDMXUZFWAQWOSFUF`](https://stellar.expert/explorer/testnet/account/GDKBMABP5OY2PC7PLCZO2GVJZGJBXF2DVBXGJF6KPDMXUZFWAQWOSFUF) |

In the week up to 15 December, the escrow contract logged 25 deposits, 10 releases and 17 returns, all on 13 December.

## 1. Pay a family by QR code (Fystack + Gaian)

The whole trip took 20 seconds.

| Time (UTC) | Step | Transaction |
|---|---|---|
| 15:25:27 | The sender deposits 16.1759770 XLM into the escrow contract | [`1e6add6a…`](https://stellar.expert/explorer/testnet/tx/1e6add6a585f45d7bc3779487b8ab076d06c7e617b73d6184b7966f40e23d542) |
| 15:25:37 | The snipe fires, and the contract releases it to the Fystack wallet | [`a014247d…`](https://stellar.expert/explorer/testnet/tx/a014247de6757d28383ba173a1cd31b6cc2ffe914a8bbb81e4ac3fcea180d37d) |
| 15:25:42 | Fystack sends the same 16.1759770 XLM to our payout account | [`8a3c4d94…`](https://stellar.expert/explorer/testnet/tx/8a3c4d9413742c0afe2c9017c07898fa3e751d42d4bbbcf2661630a86e5fe771) |
| 15:25:47 | The payout account pays the Gaian order: 2.2713261 USDC, bought from XLM in the same step | [`d8ebf024…`](https://stellar.expert/explorer/testnet/tx/d8ebf024f15b51923da68f7c14e90b7003dbf9cbfbb59f1478bc238cc07e0ef7) |

Gaian's sandbox then marks the family as paid. In the sandbox nothing reaches a real bank or wallet.

## 2. Pay a Stellar wallet

| Time (UTC) | Step | Transaction |
|---|---|---|
| 16:24:17 | Deposit of 203.1810583 XLM into the escrow contract | [`9aceafc2…`](https://stellar.expert/explorer/testnet/tx/9aceafc2ef2bf1614a0886cc751ef08df0ae6d2606712757ac57bc09a9a415ab) |
| 16:24:32 | The contract releases it to the Fystack wallet | [`15a0dabd…`](https://stellar.expert/explorer/testnet/tx/15a0dabd11e319684240e91c94add7d4a1c47a24a76f5f46ceb3296c7b43922c) |
| 16:24:42 | Fystack sends the same 203.1810583 XLM to the family's wallet | [`414fc60b…`](https://stellar.expert/explorer/testnet/tx/414fc60b6879c25f9b303277147b8451a91265caf79078ca01a854a7aed30e3f) |

## 3. The sender takes the money back alone

`withdraw` needs only the sender's own signature. Our server isn't part of it.

| Time (UTC) | Step | Transaction |
|---|---|---|
| 15:24:22 | The sender deposits 16.1759770 XLM | [`bbe8004e…`](https://stellar.expert/explorer/testnet/tx/bbe8004eaf2bd80d075377f4fe5234453de52fd27a2f6ee510770ce224158970) |
| 15:24:47 | The same wallet calls `withdraw` and gets all of it back | [`379f23db…`](https://stellar.expert/explorer/testnet/tx/379f23dbaeda03d0657c75e6e2bda065d2e4df71e2f7b60582e2df80016f2443) |

## 4. A refund from the server

| Time (UTC) | Step | Transaction |
|---|---|---|
| 15:46:07 | Deposit of 16.1619056 XLM | [`ce092e04…`](https://stellar.expert/explorer/testnet/tx/ce092e04283f14edf431d14d85d18b689a2b1036fcff62f9751e555c7d5a9fc3) |
| 15:47:07 | The snipe is called off, and `refund` sends the money back to the sender. The contract allows no other address | [`463c07e4…`](https://stellar.expert/explorer/testnet/tx/463c07e488acc0f03d54837d3523b9339abc2a603eefa9494cf13fd632e29ce8) |

## Check it yourself

- Live health, with the contract and wallet addresses the server uses: https://ratesniper-api.onrender.com/api/health
- Contract tests: `cd contracts/escrow && cargo test`
- Server tests: `cd server && npm test`
