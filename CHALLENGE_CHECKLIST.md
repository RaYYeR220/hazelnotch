# Checklist

## Best App Overall on Solana — requirements

| Requirement | Where |
|---|---|
| Project name and a short description | [README](README.md) |
| A unique Solana program written in Rust, deployed at least to devnet | [`programs/hazelnotch`](programs/hazelnotch) (Anchor 1.2) · devnet [`FrWB9jjBG8oyi2ksqy2vaGmGHGRKkysszZZrHMM21eY9`](https://explorer.solana.com/address/FrWB9jjBG8oyi2ksqy2vaGmGHGRKkysszZZrHMM21eY9?cluster=devnet) |
| Deployment addresses in the README | [README → Deployed](README.md#deployed-devnet), [`deployments/devnet.json`](deployments/devnet.json) |
| Public GitHub repo with README and setup instructions | this repository, [README → Run it](README.md#run-it) |
| Demo video under 3 minutes and a live demo link | video link in the submission · live: [hazelnotch.vercel.app/demo](https://hazelnotch.vercel.app/demo) |
| Bonus: consistent and considerable use of Solana libraries and SDKs | Anchor 1.2 + `anchor-spl` token interface (SPL Token and Token-2022) · CPI into the **Solana Attestation Service** · `@solana/kit` 8 with a **Codama**-generated client · `@solana-program/token`, `system`, `compute-budget` · **LiteSVM** tests with the real SAS binary · **Seeker Connect / Mobile Wallet Adapter** on Android · Seeker Genesis Token check via the Token-2022 group-member extension |

## Judging signals

| Signal | Evidence |
|---|---|
| Product clarity | One sentence: *every turn you keep becomes credit, and credit gets you more of the pot up front.* The demo shows it on a live circle in two minutes. |
| Real-world impact | Rotating savings circles run under a different name in every country with a build station at this hackathon. Hazelnotch fixes their two failures: the early taker who walks, and trust that can't leave the room. |
| Demo quality | Judge-driven, zero setup, every click a devnet transaction with an explorer link ([JUDGES.md](JUDGES.md)). |
| Deployment | Program + SAS credential/schema + config on devnet; web app on Vercel; Android APK in the release. |
| Repo quality | README numbers rendered from `results/`; [PROOF.md](PROOF.md) generated from the end-to-end run; [CLAIMS.md](CLAIMS.md) tags each claim; tests for program, SDK math and full circles. |
| Solana / SDK depth | See the bonus row above. |

## Partner tracks

| Track | What we use |
|---|---|
| Best DeFi App | Savings product + a credit model: unsecured payouts priced from on-chain repayment history, cash vouches, a reserve, a portable record lenders can read. |
| Best Solana app powered by Pollar | Every seat has an inbox (a token account owned by the seat PDA). On [/demo](https://hazelnotch.vercel.app/demo), **Pay by email (Pollar)** signs in with an email code and Pollar's `sendPayment` sends the turn into the inbox; `pay_from_inbox` credits it. The member — a student, say — never signs; a parent with only an email pays their turn. |
| Best Seeker Mobile App | Native Android app (Expo, not a wrapped web app), connect and sign through Seeker Connect / MWA, QR join and vouch with the camera, due-turn reminders, Seeker Genesis Token status, one-SGT-one-seat circles in the program. |
