# RateSniper

[![CI](https://github.com/zneright/RateSniper/actions/workflows/ci.yml/badge.svg)](https://github.com/zneright/RateSniper/actions/workflows/ci.yml)

**Send money home when the rate is right.**

Set the exchange rate you want. RateSniper watches it around the clock and sends the money the moment the market gets there.

Built on Stellar testnet for the **Build Your Bridge** hackathon by Stellar Chile, Stellar Türkiye and Rise In.

<p align="center"><img src="docs/screens/demo.gif" alt="Pick a rate, add the family's QR code, RateSniper watches, the family is paid, share the receipt" width="280"></p>

### At a glance

- **Both sponsors in every QR payout.** Our escrow contract releases the deposit, **Fystack** sends it from its MPC wallet, and **Gaian** pays the family's QR code in their own currency. [See one full run](docs/proof.md#1-pay-a-family-by-qr-code-fystack--gaian).
- **Fast once the rate hits.** In that run, our payment to the Gaian order landed on Stellar 10 seconds after the snipe fired, and 20 seconds after the deposit.
- **No one has to watch the chart.** A worker reads the Reflector price every minute and sends only on a fresh price.
- **The sender stays in control.** The money waits in our own Soroban escrow, and the sender can take it back with their own signature, without our server.
- **A receipt the family can trust.** Every payout has a shareable receipt with the rate that was reached, why it was sent, and each step it took (escrow, Fystack, Gaian) with its time and Stellar transaction.
- **Checked by tests.** 39 server tests and 12 contract tests run on every push.

| | |
|---|---|
| **Live demo** | https://rate-sniper.vercel.app |
| **API health** | https://ratesniper-api.onrender.com/api/health |
| **Video walkthrough** | https://www.youtube.com/watch?v=Gp19pKHkDO8 |
| **FAQ, privacy, terms** | [FAQ](https://rate-sniper.vercel.app/#/faq) · [Privacy](https://rate-sniper.vercel.app/#/privacy) · [Terms](https://rate-sniper.vercel.app/#/terms) |
| **Tracks** | Payments & Remittances · Stellar Payments with Fystack & Gaian (uses both) |
| **License** | MIT |

### Stellar tools used

| Tool | Where it shows up in RateSniper |
|---|---|
| **Stellar testnet** | Every deposit, payout and refund is a Stellar transaction you can open on stellar.expert. Horizon for balances, Friendbot for new wallets. |
| **Soroban** | Our own escrow contract in [`contracts/escrow`](contracts/escrow/src/lib.rs). It holds each deposit until the rate arrives, and the sender can take the money back without us. It can be switched off, and it's on in the live demo. |
| **Fystack** (sponsored track) | The MPC wallet that sends every payout (and holds deposits when the escrow contract is off), with a policy rule that auto-approves small testnet withdrawals. |
| **Gaian** (sponsored track) | Pays the family in their own currency in 5 countries: the Philippines, Brazil, Argentina, Peru and Colombia. Paste or upload their payment QR code, and once the rate hits, our payout account pays a Gaian sandbox order with testnet USDC on Stellar. |
| **Reflector** (ecosystem tool) | The SEP-40 price oracle. The worker reads it every minute to decide when a snipe fires, and the charts use its price history. |
| **Cavos** (ecosystem tool) | Sign-in with Google or email that gives each user a Stellar wallet, with no seed phrase. It signs every deposit. |
| **Passkey Kit** (ecosystem tool) | The second way to sign in. Your face, fingerprint or screen lock controls a smart contract wallet on Stellar, with no email and no seed phrase. |

### See it on the network

Real runs from the live demo, on Stellar testnet:

| Step | Transaction |
|---|---|
| The escrow contract releases a deposit to the payout wallet | [`15a0dabd…`](https://stellar.expert/explorer/testnet/tx/15a0dabd11e319684240e91c94add7d4a1c47a24a76f5f46ceb3296c7b43922c) |
| Fystack sends that payout to the family's wallet | [`414fc60b…`](https://stellar.expert/explorer/testnet/tx/414fc60b6879c25f9b303277147b8451a91265caf79078ca01a854a7aed30e3f) |
| QR payout: Fystack pays our payout account | [`8a3c4d94…`](https://stellar.expert/explorer/testnet/tx/8a3c4d9413742c0afe2c9017c07898fa3e751d42d4bbbcf2661630a86e5fe771) |
| The payout account pays the Gaian order in testnet USDC | [`d8ebf024…`](https://stellar.expert/explorer/testnet/tx/d8ebf024f15b51923da68f7c14e90b7003dbf9cbfbb59f1478bc238cc07e0ef7) |

Escrow contract: [`CB56ATJW…7XA4`](https://stellar.expert/explorer/testnet/contract/CB56ATJW533U64HB7UPKDRFI2MBOTTBFEBUPCJIWFYC4Y2WVZU4H7XA4) · Fystack payout wallet: [`GCJU77Q6…TPVM`](https://stellar.expert/explorer/testnet/account/GCJU77Q6QT2NS7LZKULDAK4JQCEJYKW3FBL7XTOWIA2HE6ZGCLIZTPVM)

Every flow, including taking a deposit back and a refund, is in [docs/proof.md](docs/proof.md). What the app protects against and what it trusts is in [SECURITY.md](SECURITY.md).

### Try it in a minute

1. Open https://rate-sniper.vercel.app, press **Log in** and pick Google, email or a passkey. You get a Stellar testnet wallet. Fill in a name and country, and press **Skip for now** at the ID check.
2. Press **Fund** for 10,000 free test XLM, then make a snipe and press **Create and deposit**. With Google or email you add a passkey the first time, and Cavos shows an **Approve** screen for the smart contract. For a QR recipient, press **Use demo ID**.
3. Go to **Snipes** and press **Simulate rate hit**. The contract releases your deposit, Fystack sends it on, and you get a stellar.expert link in about ten seconds. With a QR recipient (press **Use a sample** if you don't have a code), Gaian's order completes a few seconds later.

The server runs on Render's free plan and can take up to a minute to wake up on the first visit.

## Step by step

Screenshots from the live app on a phone.

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/screens/01-see-the-difference.jpg" alt="See the difference" width="240"><br><b>1. See the difference</b><br>Pick where your family is and type an amount. It shows what they get now and what they would get at a better rate.</td>
    <td width="33%" valign="top"><img src="docs/screens/02-log-in.jpg" alt="Log in" width="240"><br><b>2. Log in</b><br>Continue with Google or email, or create a passkey wallet with your fingerprint or face. No seed phrase.</td>
    <td width="33%" valign="top"><img src="docs/screens/03-profile.jpg" alt="Set up your profile" width="240"><br><b>3. Set up your profile</b><br>Your first name (it goes on receipts) and where you live. You can skip the ID check for now.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/screens/04-fund.jpg" alt="Get test money" width="240"><br><b>4. Get test money</b><br>Press <b>Fund</b> for 10,000 free test XLM.</td>
    <td width="33%" valign="top"><img src="docs/screens/05-amount-and-rate.jpg" alt="Pick your rate" width="240"><br><b>5. Pick your rate</b><br>Choose the country, the amount, and the rate you want. The +0.5%, +1% and +2% buttons help.</td>
    <td width="33%" valign="top"><img src="docs/screens/06-safety-nets.jpg" alt="Add safety nets (optional)" width="240"><br><b>6. Add safety nets (optional)</b><br><b>Send by</b> a date, so it goes at the market rate if your target never comes. <b>Stop-loss</b> sends right away if the rate drops too far.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/screens/07-recipient-and-deposit.jpg" alt="Who gets it" width="240"><br><b>7. Who gets it</b><br>Paste or upload your family's payment QR code, or press <b>Use a sample</b>. Check the summary, press <b>Create and deposit</b> and confirm with your passkey.</td>
    <td width="33%" valign="top"><img src="docs/screens/08-watching.jpg" alt="It watches for you" width="240"><br><b>8. It watches for you</b><br>The smart contract holds your deposit. RateSniper checks the rate every minute, day and night.</td>
    <td width="33%" valign="top"><img src="docs/screens/09-simulate.jpg" alt="Don't want to wait?" width="240"><br><b>9. Don't want to wait?</b><br>On <b>Snipes</b>, press <b>Simulate rate hit</b>. It runs the real payout as if the rate just got there.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/screens/10-family-paid.jpg" alt="Your family is paid" width="240"><br><b>10. Your family is paid</b><br>Fystack sends the payout on Stellar, and Gaian's sandbox pays the QR code in pesos. Open the transaction on stellar.expert.</td>
    <td width="33%" valign="top"><img src="docs/screens/11-receipt.jpg" alt="Share the receipt" width="240"><br><b>11. Share the receipt</b><br>Every payout has a receipt page with the rate, what waiting saved, and the Stellar transaction.</td>
    <td width="33%" valign="top"><img src="docs/screens/12-take-it-back.jpg" alt="Changed your mind?" width="240"><br><b>12. Changed your mind?</b><br>Press <b>Take it back myself</b> on a waiting snipe. The contract sends the deposit back to your wallet, even if our server is down.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/screens/13-telegram.jpg" alt="Get Telegram alerts" width="240"><br><b>13. Get Telegram alerts</b><br>On <b>Home</b>, press <b>Connect Telegram</b> and then <b>Start</b> in the bot. You get a message when money moves.</td>
    <td width="33%" valign="top"><img src="docs/screens/14-just-alert-me.jpg" alt="Just want a heads-up?" width="240"><br><b>14. Just want a heads-up?</b><br>Pick <b>Just alert me</b> on New snipe. No deposit: you only get a message when the rate gets there.</td>
  </tr>
</table>

---

## The problem

If you send money home, the rate on the day you send matters a lot. A family sending $500 a month from the US to the Philippines can lose a meaningful chunk of it a year just by sending on bad days. The good days do happen, but nobody can sit and refresh a rate chart all week, and by the time you notice a spike it's usually gone.

Banks and remittance apps have "rate alerts", but an alert still needs you to open the app, log in and confirm. Most of the time you miss it.

## What RateSniper does

You create a **snipe**: an amount, a target rate and a recipient. You pick where your family is first, and the currency follows. For example, "send 200 USDC to this wallet when USD/PHP hits 64.50".

- You sign in with Google or email (Cavos) or with a passkey (Passkey Kit), and get a Stellar wallet. No seed phrase and no extension.
- Your **Profile** has your name, country and phone number (optional), your ID check for each country, and your passkey. You do the ID check once. You can skip it when you sign up, and the app asks again when you first send by QR code.
- **Every snipe is confirmed with a passkey.** A passkey wallet asks by itself. If you sign in with Google or email, you add a passkey once and confirm each snipe with it.
- You fund the snipe from that wallet. The app builds one deposit, your wallet signs it, and the snipe only goes live once the deposit lands on Stellar. Cancel it and the deposit comes straight back.
- With the escrow contract on, a smart contract holds the deposit while you wait. The row links to it, and **Take it back myself** pulls the money out straight from the contract, even when our server is down.
- A worker on the server checks every active snipe against the Reflector oracle once a minute, all day and night.
- When the oracle price reaches your target, your deposit goes out on its own, through a Fystack MPC wallet, and lands on Stellar in a few seconds.
- Two optional safety nets, because real senders have rent day. **Send by** a date: if the target never comes, it goes at the market rate then. **Stop-loss**: if the rate drops to your floor, it goes right away before it gets worse. Each payout says which of the three fired it.
- Sending every month? Pick **Monthly**: say 200 USDC for 3 months, watching 10 days each month. One deposit covers every month and is split into exact per-month shares. Each month starts a normal snipe that waits for your target, and if it never comes, sends at the market rate when the window closes. Cancelling the plan refunds the months that never started, plus the share of the month that is running. On the demo there is a **Run next month now** button so you don't have to wait a month.
- Not ready to send? Switch New snipe to **Just alert me**. You pick a pair and a target, nothing is deposited, and when the oracle gets there you get a Telegram message and a notice in the app. Alerts belong to a signed-in wallet so they have somewhere to go.
- Changed your mind? **Edit** a waiting snipe to move the target, the deadline, the stop-loss or the recipient without cancelling and depositing again. The amount stays fixed because it is already deposited, and an edit is refused once a payout has started.
- The app remembers the rate when you set the snipe, so every payout shows what waiting was worth ("+₱117 vs when you set it", or in red if a stop-loss sent it lower). The Home screen adds those up.
- Nothing is paid without a deposit. The dashboard needs a login, every request about a snipe needs that wallet's session, and the server refuses to pay out any snipe whose deposit hasn't landed on Stellar. Sign-in, writes and demo payouts are also rate limited per visitor.
- The app speaks **English, Español, Filipino and Türkçe**: the landing page, every screen, receipts and the family message. It picks your browser's language the first time and remembers what you choose from the globe menu. Telegram alerts arrive in the language you had when you connected the bot.
- Every payout gets a **receipt page** you can share (`/#/r/<id>`): the amount in the family's currency, the rate, why it sent, what waiting saved, and the Stellar transaction. The recipient is masked ("Maria · GCash ••4567") and the only thing shown about the sender is their first name. It has a Share button, a copy link, and a ready-made message for your family. Telegram payout alerts link to it.
- You get the transaction link. The app shows a toast if it happens while you have it open, and if you connected Telegram, a message on your phone with the rate, the amount and what waiting saved you.
- While you type a target, the form tells you how often the market actually got there recently ("Reached twice in the last 24 hours, most recently 3h ago", or how far below it the high was). Watching snipes show the same for the past week. It's past prices from the oracle history, never a forecast.
- A price chart shows the last 24 hours (or 7 days) with your targets drawn on it, so you can see how far the market has to move. While you type a target on the New snipe form, its line moves on the chart.

Recipients can be:

| Recipient | What happens when the rate hits |
|---|---|
| **Payment QR code** (Philippines QR Ph, Brazil Pix, Argentina, Peru, Colombia) | Fystack pays our payout account, which pays a Gaian order in testnet USDC. Gaian's sandbox marks the family as paid. The receipt shows Gaian's rate, fee and order number. |
| **Stellar address** | Fystack pays it directly. |
| **Account number** | Fystack pays our payout account. The step into the bank is simulated. |

All of it is sandbox, so no real money arrives.

### Where it works

| Where the family is | Rate to watch | Last step |
|---|---|---|
| Philippines, Brazil, Argentina, Peru, Colombia | Live from Reflector | Gaian sandbox order, by QR code |
| Türkiye, Mexico, India, Nigeria, Kenya | Live from Reflector | Simulated, Gaian does not pay there |

Gaian also pays in Vietnam, Thailand and Indonesia, but Reflector has no price for those currencies, so there is nothing to trigger on yet.

### For judges: demo mode

Waiting for USD/PHP to move is no fun in a five-minute review. Log in, fund the wallet with free test XLM and deposit into a snipe. Then open **Snipes** and press **Simulate rate hit**. It tells the server to act as if the oracle just printed your target, and runs the **real** payout path: the same Fystack withdrawal, the same on-chain transaction. You'll see "Paid in 4.8s" with a stellar.expert link you can open.

## How it's built

```
 Browser (React + Vite)                         Server (Node + Express)
 ┌──────────────────────────┐   /api/*    ┌───────────────────────────────────┐
 │ Cavos login + wallet     │ ──────────▶ │ routes: snipes, rates, health      │
 │ Horizon balances         │             │                                   │
 │ create / list snipes     │             │ worker (node-cron, every minute)  │
 │ demo: simulate rate hit  │             │   1. read Reflector (SEP-40)      │
 └──────────────────────────┘             │   2. target reached? fire snipe   │
                                          │   3. settle pending payouts       │
                                          │                                   │
                                          │ payout                            │
                                          │   Fystack MPC wallet (sandbox)    │
                                          │   fallback: testnet treasury      │
                                          │   QR code: Gaian order (sandbox)  │
                                          │                                   │
                                          │ Postgres  (JSON files locally)    │
                                          └───────────────────────────────────┘
                                                │                 │
                                    Soroban RPC │                 │ Fystack API
                                     (Reflector)│                 ▼
                                                ▼          Stellar testnet
```

### Stack and partners

| | What it's used for |
|---|---|
| **Stellar testnet** | Where every payout lands. Horizon for balances, Friendbot to fund new wallets. |
| **Cavos** (`@cavos/kit`) | Seedless login. Email or Google gives you a Stellar account; the USDC trustline is sponsored, so a fresh account with 0 XLM can add it. |
| **Passkey Kit** (`passkey-kit`) | Passkey sign-in. The wallet is a Soroban contract (a `C…` address) that only obeys its passkey. The server submits its transactions and pays the network fees. |
| **Reflector** (SEP-40) | The price source. The server calls `lastprice` through Soroban RPC `simulateTransaction`, so reading costs nothing and needs no funded account. The chart history comes from `prices` and `price(asset, timestamp)`, which backfill the last day on startup. |
| **Fystack** | The payout wallet. An MPC wallet in the Fystack sandbox sends each payout with a per-snipe idempotency key. A policy rule auto-approves small testnet payouts, so nobody has to click Approve. |
| **Gaian** (API v2) | Local payouts by QR code in five countries. Quote, order, a path payment from XLM to the exact USDC on Stellar testnet, then verify and poll until the order completes. |

The rest of the stack:

| Part | Built with |
|---|---|
| **Client** | React 19, Vite 8, TypeScript, Tailwind CSS 4, `@stellar/stellar-sdk`, three.js (3D on the landing page), jsQR (reads QR pictures in the browser), SimpleWebAuthn (passkey prompts) |
| **Server** | Node 22, Express 5, TypeScript, node-cron, `@stellar/stellar-sdk`, `@fystack/sdk`, `pg` |
| **Smart contract** | Rust and `soroban-sdk` 26 |
| **Alerts** | Telegram Bot API |
| **Hosting** | Vercel for the client, Render for the server and Postgres |

Storage is Postgres when `DATABASE_URL` is set, and plain JSON files in `server/data/` when it isn't, so you can run it locally without a database.

### The escrow contract

A small Soroban contract, under 200 lines. It is optional: without `ESCROW_CONTRACT_ID` the Fystack wallet holds deposits.

```
you ── deposit ──▶ contract ── release (rate hit) ──▶ Fystack wallet ──▶ your family
 ▲                    │
 └── withdraw (you) / refund (you cancelled in the app)
```

- Money can only leave to the sender or to one Fystack wallet, fixed when the contract is made. Nobody can change that wallet, the operator or the code. There is no admin.
- `withdraw` needs only the sender. `release` and `refund` need our server's key, and neither can send money anywhere else.
- Each deposit leaves in numbered parts, used once and in order, so a repeated request can't pay twice and a released part can't be refunded too. A monthly plan has one part a month.

What it doesn't do:

- **It can't check the rate.** Reflector's testnet feed doesn't have most of these currencies, so the contract trusts our server to release at the right time. A stolen server key could release early, but only into the Fystack wallet.
- **After the release we hold the money** for the few seconds until Fystack pays.
- **Fystack doesn't count money that a contract sends it**, though the wallet has it on Stellar. So the server compares Fystack's own balance with what it owes, and new deposits go straight to the Fystack wallet when that runs low.
- **It has not been audited.** Its own tests cover theft, double payouts, forged amounts and thousands of random calls, and each flow above was run on testnet. I also ran the Scout scanner: it marked two sums in `use_part` as critical and one `unwrap` as medium. I checked them by hand and they're safe: the amount is compared with what's left first, overflow stops the call, and the settings are always written when the contract is made.

### Things I spent time on

- **Proving the wallet is yours.** Knowing an address isn't enough to see or touch its snipes. When you sign in, the server sends a SEP-10 style challenge transaction, your Cavos wallet signs it (nothing is submitted), and the server checks that signature against the account's signers on Horizon before issuing a 24-hour session. Listing, creating, funding, simulating and cancelling a wallet's snipes, and linking Telegram, all require it.
- **A stolen login can't redirect money.** Changing who gets paid needs the passkey, or a new signature from the wallet if there is no passkey yet, on top of the login. Each answer works once, and so does each login proof. Logging out ends the session on the server too.
- **A passkey on every snipe.** A Cavos wallet can sign small payments without asking (it does ask before a contract call), so the server also wants an answer from the sender's passkey before it submits a deposit. The answer is tied to that one snipe, works once, and has to come from our site with a fingerprint, face or screen lock. Adding the first passkey needs a signature from the wallet, and replacing it needs the old passkey. If the old one is lost, there is a 24-hour wait, with a Telegram alert and a button to stop it. Cancelling never needs a passkey.
- **Recipients are encrypted before they're stored.** With `DATA_KEY` set, names, account numbers and QR codes are kept as AES-256-GCM, tied to their snipe. Senders' names and phone numbers are encrypted the same way, and without `DATA_KEY` the app doesn't take a phone number at all. The server refuses to start with the wrong key instead of paying the wrong person.
- **Passkey wallets without trusting the relay.** A passkey wallet can't pay fees, so the server submits for it, but only two things: a new wallet running the known Passkey Kit code, and a deposit that matches a snipe exactly. The wallet contract checks the passkey signature itself, so the server can't move its funds. Passkey sign-in checks the site, a one-time challenge and the signature against the key used to create the wallet.
- **Refunds to a passkey wallet take two transfers.** The escrow contract pays them directly, but Fystack can't pay a `C…` address, so it pays the relay account and the relay passes the same amount on. Each hash is saved before it's sent, so a restart in between picks up where it stopped instead of paying again.
- **Checking what the user signs.** The server builds the deposit, but it also checks the signed result before submitting: right sender, vault, amount, asset and memo, or it's rejected. If Horizon times out, the hash is already saved and the worker confirms the deposit later. Unsigned snipes are dropped after 30 minutes.
- **A refused payout comes back on its own.** If Fystack or the network turns a funded payout down for good, the deposit is refunded. If the answer is unclear, RateSniper keeps asking instead, so nobody gets both the payout and the refund.
- **Refunds that can't double.** A cancel gets its own idempotency key, so if a refund is retried after an error, Fystack replays it instead of sending again. Cancelling a monthly plan works out what's left on the locked row, so a month that starts at the same moment can't be refunded twice.
- **Never paying twice.** A snipe moves from `WATCHING` to `EXECUTING` with a compare-and-set, so the worker and the demo button can't both fire it. Fystack gets the same idempotency key on every retry. The treasury path saves the transaction hash before broadcasting, and after a crash it checks Horizon for that hash before trying again.
- **Not trusting the payment Gaian hands us.** Gaian returns a ready-made transaction to sign. Before signing, the server checks it is a single testnet payment from our account to the order's address, for the quoted USDC, with the order's memo, and that it can't cost more than the snipe deposited. The hash is saved before sending, and a new payment is only made once the old one has expired unseen, so a crash can't pay twice.
- **The QR code says who gets paid.** The server reads the bank, account and name from the code itself, checks its checksum and asks Gaian if it can pay it, all before the deposit. One-time and fixed-amount codes are refused, because they can't wait for a rate.
- **Never firing on a stale price.** The worker only acts on a fresh oracle read, and that includes deadlines and stop-losses: a missed deadline waits for a real price rather than sending at a cached one. Cached or fallback prices are shown in the UI, labelled as such, and are never used to trigger a payout.
- **Pending isn't failed.** If a Fystack withdrawal needs a human approval, or a status check times out, the snipe stays pending and the worker keeps checking until Fystack gives a final answer.

### Honest notes

- **The FX pairs come from Reflector mainnet.** Reflector's testnet FX feed doesn't list most of these currencies. The server reads them from the mainnet FX contract through a read-only simulation: no account, no signature, no funds. A second RPC server takes over if the first one fails. XLM/USD comes from the testnet feed. Everything that moves money is testnet.
- **The local payout is a sandbox order.** Gaian's sandbox runs the whole order and reports it completed, but nothing reaches a real bank account or wallet.
- **If Gaian fails, the sender gets the deposit back, even after we paid Gaian.** Gaian's docs don't say whether it returns a failed payment, so that refund comes from our own payout account, up to `GAIAN_REFUND_LIMIT_XLM` a day. Past the limit it waits until someone raises it or the day is over. While Gaian's answer is unclear nothing is refunded, so a family can't be paid and the sender refunded too.
- **QR codes were tested with made-up ones.** The sample codes follow each country's format and Gaian's sandbox accepts them. Real codes from Brazil, Argentina, Peru and Colombia still need testing.
- **Everyone who sends has their own ID check.** Each wallet gets its own Gaian user and does the check on Gaian's page. The documents never reach this server, which only keeps which Gaian user belongs to which wallet. It's checked per country before the snipe is made and again before we pay, and if Gaian turned the sender down in between, the deposit goes back.
- **The demo has a shared ID.** With `DEMO_MODE` on, someone who hasn't done the check can press **Use demo ID** and send under one shared, approved test user, and the Snipes page says so. Someone Gaian rejected can't use it. With `DEMO_MODE=false` there is no shared user and nobody sends by QR code unchecked.
- **The passkey guards snipes, not the whole wallet.** Someone who fully takes over a Google account could still move funds out of that Cavos wallet without using RateSniper. A passkey wallet doesn't have that gap, because its contract only obeys the passkey.
- **Names aren't checked.** The name on a receipt is what the sender typed, and it isn't compared with their ID check.
- **An ID check is tied to a wallet, not a person.** Someone rejected on one wallet could try again with a new one, so a real launch would also need Gaian to spot the same person twice.
- **We cover Gaian's fee and its rate.** The family gets exactly the amount shown at the Reflector rate that fired. Gaian's own rate is lower, by about 1% for the Philippines and Peru, 6 to 7% for Argentina and Brazil and 10% for Colombia (December 2026), and our testnet payout account pays the difference. A real service would have to price that in.
- **Who holds the deposit depends on a switch.** With `ESCROW_CONTRACT_ID` set it's our smart contract. Otherwise it's the Fystack MPC wallet, and then you trust us to give it back. Snipes keep the holder they started with. See [the escrow contract](#the-escrow-contract) for what it does and doesn't protect.
- **Deposits are in XLM.** It's sized at the Reflector XLM/USD price when you create the snipe, and paid out (or refunded) as exactly that XLM, so the vault never gains or loses on a price move.
- **The Fystack wallet sends XLM.** A Friendbot-funded sandbox wallet has no testnet USDC, so the USDC amount is converted at the Reflector XLM/USD price and sent as XLM. The receipt says so.

---

## Running it locally

You need Node 22.12 or newer.

```bash
git clone https://github.com/zneright/RateSniper.git
cd RateSniper

cd server
npm install
cp .env.example .env
npm run dev          # http://localhost:4000

# second terminal
cd client
npm install
cp .env.example .env
npm run dev          # http://localhost:5173
```

The server works with an empty `.env`. With no Fystack keys it pays out from a testnet treasury that it creates and funds through Friendbot on first start, so you can try the whole flow right away.

### Tests

```bash
cd server && npm test                 # rate triggers, safety nets, QR codes, the Gaian payment check, refunds, encryption, alerts
cd contracts/escrow && cargo test     # the escrow contract
```

GitHub runs these on every push, along with the type checks and both builds.

### Cavos

1. Create an app at [cavos.xyz](https://cavos.xyz) and put its ID in `client/.env` as `VITE_CAVOS_APP_ID`.
2. In the app settings, add `http://localhost:5173` as an allowed web origin and `http://localhost:5173/` (with the trailing slash) as a callback URL. Without both, Google login fails with "redirect_uri is not registered".
3. Optional: by default a wallet's key lives in the browser that created it, so another browser can see the balance but can't sign. Cavos fixes that with **hardware-isolated recovery** (Dashboard → App → Environments; part of their Complete plan). Turn it on there, then set `VITE_CAVOS_SOCIAL_RECOVERY=true` in `client/.env` (and on Vercel). The app then restores the wallet on any browser the user signs in on.

### Passkeys

Nothing to set up, but a passkey belongs to the domain it was made on: one from `localhost` doesn't work on the deployed site. The site's address has to be listed in the server's `CLIENT_ORIGIN`. Set `TREASURY_SECRET` on the server too, because the relay account's key is derived from it. For a passkey wallet, the passkey is the only key, so deleting it means losing the wallet. The passkey added to a Google or email account only confirms snipes, and can be replaced from the Profile page.

### Fystack (optional, sandbox only)

1. Sign up at the **sandbox**, `enterprise-sandbox.fystack.io`. Keys from the regular dashboard are production keys, and production only has Stellar mainnet, so the server refuses them.
2. Create an MPC wallet and fund its Stellar testnet address with Friendbot.
3. Create an API key: **Server Secret**, role **Proposer**. Put the key, secret, workspace ID and wallet ID in `server/.env`. Set `FYSTACK_ASSET=XLM` and `FYSTACK_ASSET_ID=c3f7a0b2-4d8e-4f26-8b3c-9e5d2f7a1b66`.
4. Run `npm run fystack:info` in `server/`. It lists what your key can see, so you can confirm the wallet and assets.
5. Turn on 2FA for your account. Fystack asks for it on manual approvals.
6. **Auto-approve payouts:** go to Wallet → Settings → **Policy rules** → Create Policy. Add a rule with **Trigger action** `Withdrawal create`, **Effect** `ALLOW`, and the condition **Withdrawal · Asset Symbol** is any of `XLM`. If the page offers an amount condition, add a limit too, so a stolen server key can't empty the wallet without an approval. Attach it to your wallet and enable it. Withdrawals that don't match the rule still wait for an approval.

### Gaian (optional, sandbox only)

Without it, bank payouts stay simulated and the QR option is hidden. The server only ever talks to `sandbox.gaian.network`.

1. At [client-admin.gaian.network](https://client-admin.gaian.network), turn the **Production** switch **off**, then create an API key. Put both halves in `server/.env`.
2. Run `npm run gaian:info` in `server/`. It checks the key and makes a sandbox user, then prints a link for that user's ID check.
3. Open the link. It must say **Sandbox**. Choose the **Approved** test result and use a sample document, not your own ID.
4. Put the user's ID in `GAIAN_USER_ID` and run the check again. Every line should say `yes`. This user is only the demo's shared one. Senders who do their own check get their own.

### Telegram alerts (optional)

1. In Telegram, message [@BotFather](https://t.me/BotFather), send `/newbot` and pick a name. It gives you a token.
2. Put it in `server/.env` as `TELEGRAM_BOT_TOKEN` and restart the server. The log says `[telegram] polling as @yourbot`.
3. Sign in to RateSniper, and on the Home screen press **Connect Telegram**. It opens the bot with a one-time code; press **Start** and the page shows **On**. **Send test** checks it end to end.

Messages go out when a deposit confirms, a snipe pays out, a refund lands, or something fails. Send `/stop` to the bot to turn them off. The server long-polls Telegram rather than using a webhook, so it works the same on your laptop and on Render, but only one server can use a given bot at a time. You need to be logged in to connect: alerts follow a wallet.

With the Fystack keys set and `PAYOUT_PROVIDER=auto`, Fystack is used first. If Fystack errors, the payout falls back to the testnet treasury, and the receipt notes it. Set `PAYOUT_PROVIDER=fystack` to turn off the fallback.

---

## Deploying

### Server on Render

`render.yaml` at the repo root sets this up as a Blueprint: **New → Blueprint**, then pick the repo. Or create a web service by hand:

- Root directory `server`, build `npm ci && npm run build`, start `npm start`, health check `/api/health`.
- `CLIENT_ORIGIN` = your Vercel URL, e.g. `https://rate-sniper.vercel.app`. Comma-separate it if you also want localhost.
- `TREASURY_SECRET` = the `secret` from your local `server/data/treasury.json`. Free instances have no disk; without this, a new treasury is generated on every deploy.
- `DATABASE_URL` = the **internal** URL of a Render Postgres database in the same region. The Blueprint creates one for you.
- `SESSION_SECRET` signs logins and `DATA_KEY` encrypts recipients and profiles. Use two different random values of 32 characters or more, for example from `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Keep a copy of `DATA_KEY`: without it the stored recipients can't be read. Both are optional.
- `DEMO_MODE=false` turns off the **Simulate** and **Run next month now** buttons.
- The Fystack and Gaian variables from your local `.env`. Leave `SETTLEMENT_ADDRESS` empty, because the server has to hold that account's key to pay Gaian.

Snipes, receipts, Telegram links and price history live in Postgres, so they survive restarts and deploys. If the server stops halfway through a deposit, payout or refund, it finishes the job when it comes back. `/api/health` shows which storage is in use.

Two limits of the free plan: a free database expires 30 days after you create it, and the service sleeps after 15 idle minutes, which pauses the worker. Without `DATABASE_URL`, everything resets on each restart.

### Escrow contract (optional)

Needs Rust with the `wasm32v1-none` target and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli). `operator` and `vault` are in your server's `/api/health`. Run it from `contracts/escrow`:

```
cargo test
stellar contract build
stellar keys generate deployer --fund --network testnet
stellar contract deploy --wasm target/wasm32v1-none/release/ratesniper_escrow.wasm --source deployer --network testnet -- --operator <operator> --payout <vault> --token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
```

Put the address it prints in `ESCROW_CONTRACT_ID`. The long token address is testnet XLM. The server reads the contract's settings first and ignores one that was made for another key or wallet. `escrow` in `/api/health` shows the address when it's in use. Emptying the variable only affects new snipes.

### Client on Vercel

- Import the repo and set the root directory to `client`. Vercel detects Vite.
- Environment: `VITE_API_URL` = your Render URL (e.g. `https://ratesniper-api.onrender.com`) and `VITE_CAVOS_APP_ID`.
- In Cavos, add the Vercel URL as an allowed origin and the same URL with a trailing slash as a callback.

---

## Project layout

```
client/   React app (views, hooks, Cavos + Horizon helpers)
  src/landing/                the public landing page; its 3D scenes (three.js) load only there
contracts/escrow/   the Soroban contract that can hold deposits, and its tests
server/   API, worker, Reflector reader, payout adapters
  src/services/reflector.ts   oracle reads, cache, fallback
  src/services/payout.ts      Fystack + treasury payouts
  src/services/escrow.ts      the escrow contract: deposit, release, refund
  src/services/local.ts       the last step of a QR payout, through Gaian
  src/services/identity.ts    each sender's own ID check with Gaian
  src/services/confirm.ts     the passkey that confirms every snipe
  src/services/profile.ts     sender's name, country and phone
  src/worker.ts               the once-a-minute loop
  test/                       server tests (npm test)
render.yaml                   Render blueprint for the server
docs/proof.md                 real testnet transactions for every flow
SECURITY.md                   what's protected, what's trusted, how to report a problem
```

Everything here runs on Stellar testnet and sandboxes. No real money moves.
