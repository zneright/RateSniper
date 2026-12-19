# Security

RateSniper runs on Stellar testnet and partner sandboxes only. No real money moves. The escrow contract has **not been audited**, so don't use this code with real funds.

## Reporting a problem

Please report a security problem privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. Don't open a public issue for it.

## Who can move money

| Money | Who can move it | Where it can go |
|---|---|---|
| A deposit in the escrow contract | The sender, alone (`withdraw`) | Back to the sender |
| | Our server key (`release`, `refund`) | The one Fystack wallet fixed when the contract was made, or back to the sender |
| The Fystack payout wallet | Our server, through Fystack's MPC signing and its policy rules | The snipe's recipient, a refund to the sender, or the payout account for Gaian orders |
| The payout account | Our server | Only payments checked against a Gaian order (below) |

The contract has no admin. Nobody can change its payout wallet, its operator or its code. Each deposit leaves in numbered parts, used once and in order, so a repeated call can't pay twice and a released part can't also be refunded. Real runs of each path are listed in [docs/proof.md](docs/proof.md).

## What we trust, and what that means

- **Our server decides when the rate hits.** Reflector's testnet feed doesn't carry most of these currencies, so the contract can't read the rate itself. If the server key were stolen, a deposit could be released early, but only into the Fystack wallet, never to an attacker.
- **After a release, we hold the money for a few seconds** until Fystack pays it on.
- **Rates come from Reflector.** Only a fresh oracle read can fire a snipe. Cached or fallback prices are shown labelled and never trigger a payout.
- **Gaian's sandbox** runs the local payout. Before we sign the payment Gaian sends back, the server checks that it is one payment, from our account, to the order's address, for the quoted USDC, with the order's memo, that it expires within 10 minutes, and that it can't cost more than the snipe deposited.

## How accounts are protected

- **Sign-in proves you own the wallet.** You sign a SEP-10 style challenge (nothing is submitted), and the server checks the signature against the account's signers on Horizon.
- **A passkey confirms every deposit**, and the answer works once, for that one snipe. Changing who gets paid needs the passkey too, or a new wallet signature if no passkey is set up yet.
- **QR pictures never leave your device.** The code is read from the picture in your browser, and only its text is sent, by a signed-in user, up to 512 characters. The server refuses it unless its checksum is right, it's from the country you picked, it has no fixed amount and isn't single-use. You then see the name and bank it pays before you deposit.
- **Recipients are encrypted at rest** with AES-256-GCM, tied to their snipe, so one row's recipient can't be moved to another.
- **Rate limits** on sign-in, writes, passkeys, ID checks, Telegram and the demo buttons. Basic security headers on every response.
- **Secrets stay in `.env`**, which is never committed. `.env.example` lists every setting without values.

## Known gaps

- Not audited.
- The contract trusts the server about the rate (see above).
- A Cavos wallet whose Google or email account is fully taken over can still be emptied outside RateSniper. Passkey wallets don't have this gap.
- An ID check is tied to a wallet, not a person.
- Demo mode has a shared, approved test ID and buttons that fire a snipe without waiting for the rate. Turn it off with `DEMO_MODE=false`.

More detail is in the README under [The escrow contract](README.md#the-escrow-contract), [Things I spent time on](README.md#things-i-spent-time-on) and [Honest notes](README.md#honest-notes).

## Tests

`cargo test` in `contracts/escrow` covers theft, double payouts, forged amounts and random calls. `npm test` in `server` covers the rate triggers, QR codes, the Gaian payment check, refunds and encryption. GitHub runs both on every push.
