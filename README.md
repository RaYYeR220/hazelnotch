# Hazelnotch

**Savings circles that remember.** Every turn you keep becomes a notch — a credit record signed on Solana — and your notches let the next circle hand you more of the pot up front.

**Try it:** [hazelnotch.vercel.app/demo](https://hazelnotch.vercel.app/demo) — take a seat in a live five-person circle on Solana devnet. No wallet, no install, no funds of your own: the page gives you a devnet wallet and test dollars, and every button is a real transaction. On Android or Solana Seeker: [download the APK](https://github.com/RaYYeR220/hazelnotch/releases/tag/v0.1.0).

Reviewing? [JUDGES.md](JUDGES.md) is a five-minute path; [PROOF.md](PROOF.md) has every transaction of a full circle; [CLAIMS.md](CLAIMS.md) says what is live, reproducible or modeled; [MOCKS.md](MOCKS.md) draws the line between real and simulated.

---

Every country with a build station at this hackathon has a word for the same thing: *tanda* and *junta* in Latin America, *consórcio* in Brazil, *ajo* and *esusu* in Nigeria, *tontine* in Togo, *chama* in Kenya, *ekub* in Ethiopia, *chilimba* in Zambia, *gameya* in Egypt, *stokvel* in South Africa, *hui* in China and Taiwan, *chit fund* and *committee* in India and Pakistan, *arisan* in Indonesia, *pia huay* in Thailand, *tanomoshi* in Japan, *kasa vzayemodopomohy* in Ukraine. Five to twelve people each put in the same amount every week, and each week one of them takes the whole pot.

It is the oldest credit system there is, and it has two problems:

1. **Whoever takes the pot early can walk away.** The people still waiting for their turn lose the money. The only defence is knowing everyone personally.
2. **The trust never leaves the room.** A woman who has run her circle on time for fifteen years has no credit score. A student who kept every turn in Lagos arrives in Lisbon as a stranger.

Hazelnotch fixes both with one mechanism.

## How it works

- **A circle** is a Solana program account: *n* seats, a contribution, a round length, a vault.
- **When you take the pot in round *k*,** you still owe *(n − 1 − k)* turns. The program pays you the pot minus whatever part of that debt is **not** backed by credit you have earned. That part — the **holdback** — stays in the vault and pays your remaining turns automatically. A first-timer with no history gets back only what is not owed; a member with history gets most of the pot now.
- **Credit is earned, not declared.** It is 50% of everything you have ever paid on time (capped at $500), and walking away costs twice what you took.
- **Friends can vouch with cash, not words.** A vouch is escrowed in the vault; it counts like credit for the person it backs, covers their turns if they walk, and comes back when the circle ends.
- **The order is set by trust.** At start the most trusted seats go first.
- **Anyone can pay your turn.** Every seat has an inbox — a token account owned by the seat itself. A parent abroad, an exchange withdrawal or an email wallet ([Pollar](https://pollar.xyz)) can send dollars to it; the permissionless `pay_from_inbox` crank credits exactly one turn per round, and anything extra waits as prepaid turns. The member never has to sign, and can take the rest back with `withdraw_inbox`.
- **Every seat ends with a notch:** an attestation in the [Solana Attestation Service](https://github.com/solana-foundation/solana-attestation-service), written by a CPI from the program in its own step (`write_notch`), after `seal_seat` has already settled the money. The credential's only authorized signer is the program's own PDA, so a notch cannot be written by hand — not by us, not by anyone. Any app can read a wallet's notches with one `getProgramAccounts` call.
- **If someone walks,** each missed turn is covered in order: their own holdback, then cash vouched for them, then the circle's small reserve (1% of every pot). A seat that walks before its own turn forfeits its pot to the reserve, which is shared back to everyone who kept paying. The walk is written into their notch.

## Numbers

<!-- numbers:start -->
| | Plain circle | Full collateral | **Hazelnotch** |
|---|---|---|---|
| Honest members lose, per $100 put in | $3.76 | $0.00 | **$1.68** (55.4% less than a plain circle) |
| First-turn taker gets up front | 100.0% | 10.9% | **97.9%** (9.0× full collateral) |
| Circles where any honest member lost money | 43.6% | 0.0% | 25.9% |

Modeled: 20,000 simulated circles of 8 × $50, members with 0–3 past circles, 10% opportunistic walkers, 2% hardship per round ([assumptions and every other cell](results/sim-summary.md)).

Live: a full five-seat demo circle on devnet ([`6gRQmTqb…`](https://explorer.solana.com/address/6gRQmTqbZ5m1mFP6ygsPRovosqd2H7Z9CSwz8XAkQPsE?cluster=devnet)) ran end to end in 104 s and 42 transactions; a member walked after taking the pot; their next turn was paid from their own holdback, the $400 after that came out of their friend's vouch, and honest members were short **$0** ([results/e2e-devnet.json](results/e2e-devnet.json)).
<!-- numbers:end -->

These are produced by `npx tsx scripts/render-numbers.ts` from the files in [`results/`](results); nothing above is typed by hand.

## What's in the repo

| Path | What it is |
|---|---|
| [`programs/hazelnotch`](programs/hazelnotch) | The Solana program (Anchor 1.2). Circles, seats, vouches, holdback-priced payouts, defaults, seat inboxes, SAS notches, Seeker Genesis Token gate. |
| [`tests/litesvm`](tests/litesvm) | Integration tests running the real program binary **and the real SAS program binary** (dumped from devnet) in LiteSVM. |
| [`packages/sdk`](packages/sdk) | TypeScript SDK on `@solana/kit` 8: a Codama-generated client from the IDL, instruction builders with every PDA and remaining account filled in, the payout math mirrored from Rust, and `fetchNotches` — the reader any lender or app can use. |
| [`packages/engine`](packages/engine) | Server-side runner for demo circles: resident members, a test-dollar faucet and the permissionless crank. |
| [`apps/web`](apps/web) | Next.js app: the live demo, the notch passport (`/notch/<wallet>`) and the API. |
| [`apps/mobile`](apps/mobile) | Native Android app (Expo, Seeker Connect / Mobile Wallet Adapter). |
| [`sim`](sim) | Monte Carlo model comparing a plain circle, full collateral and Hazelnotch. |
| [`scripts`](scripts) | Devnet setup, history seeding, the end-to-end run, number rendering. |

## Deployed (devnet)

| | Address |
|---|---|
| Program | [`FrWB9jjBG8oyi2ksqy2vaGmGHGRKkysszZZrHMM21eY9`](https://explorer.solana.com/address/FrWB9jjBG8oyi2ksqy2vaGmGHGRKkysszZZrHMM21eY9?cluster=devnet) |
| Config | [`DLhVbDseknLoV3VCsof8vP8XxEmm3hS2nhvDTK4mgTF8`](https://explorer.solana.com/address/DLhVbDseknLoV3VCsof8vP8XxEmm3hS2nhvDTK4mgTF8?cluster=devnet) |
| Attester PDA (the only notch signer) | [`3Knmim1HRmFFqBVWVLcSPxesvQz4VQcdxqN2cif3JK3j`](https://explorer.solana.com/address/3Knmim1HRmFFqBVWVLcSPxesvQz4VQcdxqN2cif3JK3j?cluster=devnet) |
| SAS credential | [`n1EY7QHa3FpVNhLHZnw5byBjXp96H1suWLVrgs9kBCF`](https://explorer.solana.com/address/n1EY7QHa3FpVNhLHZnw5byBjXp96H1suWLVrgs9kBCF?cluster=devnet) |
| SAS schema `notch` | [`9azNjD2yzdzevpGmYkhKHc62nYrJANR5JbVYoUoNyJX8`](https://explorer.solana.com/address/9azNjD2yzdzevpGmYkhKHc62nYrJANR5JbVYoUoNyJX8?cluster=devnet) |
| Test dollar mint (6 decimals, devnet only) | [`4GEbkGqGpwvKWZMCdv7WnvoFyqhPR7hAGea21TwtYZrH`](https://explorer.solana.com/address/4GEbkGqGpwvKWZMCdv7WnvoFyqhPR7hAGea21TwtYZrH?cluster=devnet) |

All of these are in [`deployments/devnet.json`](deployments/devnet.json).

## Run it

Requirements: Rust 1.95+ (1.97 for the LiteSVM tests), Solana CLI (Agave 3.x+), Anchor CLI 1.2, Node 24.

```bash
# program
cargo build-sbf --manifest-path programs/hazelnotch/Cargo.toml
anchor idl build -p hazelnotch -o target/idl/hazelnotch.json
cargo test -p hazelnotch --lib                               # payout math, SAS encoding, SGT parsing
cargo +1.97.1 test -p hazelnotch-tests -- --test-threads 1   # 10 full-circle tests in LiteSVM with the real SAS binary

# TypeScript
npm install
npm run codegen            # regenerate the client from the IDL
npm run test -w @hazelnotch/sdk

# web (reads keys/admin.json and keys/bot-seed.hex locally, or ADMIN_KEY / BOT_SEED in production)
npm run dev -w @hazelnotch/web

# model
npx tsx sim/run.ts
```

| Env var | Where | What |
|---|---|---|
| `ADMIN_KEY` | web server | Devnet keypair (JSON array) that pays fees for the crank and is the test-dollar mint authority. |
| `BOT_SEED` | web server | 32-byte hex secret the resident demo members' keys are derived from. |
| `RPC_URL` / `WS_URL` | web server | Devnet RPC (default `rpc.magicblock.app/devnet`). |
| `NEXT_PUBLIC_RPC_URL` / `NEXT_PUBLIC_WS_URL` | browser | RPC the browser wallet sends through. |

## Honest limits

- **Devnet.** The program, the notches and every demo transaction are real, but the dollars are a test mint. Mainnet needs real USDC and is the next step.
- **Credit only protects against walking, not against hardship.** In the model, when nobody walks, Hazelnotch's losses are only modestly below a plain circle's; credit lines are unsecured by design and a member hit by hardship can still leave a gap the reserve doesn't fully cover. See [`results/sim-summary.md`](results/sim-summary.md) for the cells that cut against us.
- **The simulation is a model,** not data from real circles, and it treats a member who stops paying before their turn slightly differently from the program (the model refunds them at par at the end; the program forfeits their pot to the honest members).
- **A fresh wallet has no history,** so walking away and starting over is possible — but a fresh wallet also has no credit, so it can never take an unsecured dollar. On Seeker phones a circle can require a Seeker Genesis Token per seat (one device, one seat).
- **The cap matters.** With a $500 cap, the most trusted member of a small circle can take the whole pot with nothing held back. The cap is a protocol parameter and should scale with circle size.

## Built during the hackathon

Everything in this repository was written during the Dev3pack Global Hackathon (27–29 November 2026). No prior code.

## License

MIT
