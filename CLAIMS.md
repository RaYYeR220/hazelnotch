# Claims

Every public statement about Hazelnotch, with how you can check it.

- **VERIFIED-LIVE** — happening on Solana devnet now; follow the link.
- **REPRODUCIBLE** — run the named command and get the same result.
- **MODELED** — output of the simulation; true of the model, not observed in real circles.
- **NOT CLAIMED** — things we are deliberately not saying.

| Claim | Tier | Evidence |
|---|---|---|
| The program is deployed and running on Solana devnet. | VERIFIED-LIVE | [Program](https://explorer.solana.com/address/FrWB9jjBG8oyi2ksqy2vaGmGHGRKkysszZZrHMM21eY9?cluster=devnet), [PROOF.md](PROOF.md) |
| Notches are Solana Attestation Service records written by a CPI from the program. | VERIFIED-LIVE + REPRODUCIBLE | Any notch in [PROOF.md](PROOF.md) is owned by the SAS program; `tests/litesvm/tests/circle.rs::first_circle_holds_back_what_is_still_owed` decodes one byte by byte |
| Only the program can write a notch. | VERIFIED-LIVE | The [credential](https://explorer.solana.com/address/n1EY7QHa3FpVNhLHZnw5byBjXp96H1suWLVrgs9kBCF?cluster=devnet) lists one authorized signer, the program PDA `3Knmim1H…`; SAS rejects any other signer (`create_attestation` checks it) |
| Any app can read a wallet's notches without our server. | REPRODUCIBLE | `fetchNotches` in [`packages/sdk/src/notch.ts`](packages/sdk/src/notch.ts) is one `getProgramAccounts` with two memcmp filters |
| A first-time member who takes the pot early gets only what they will not owe back; members with credit get more up front. | REPRODUCIBLE + VERIFIED-LIVE | `math.rs` tests, `notches_move_the_pot_up_front` test, the demo's round splits |
| A walk is covered by the walker's holdback, then vouched cash, then the reserve, and written into their notch. | REPRODUCIBLE + VERIFIED-LIVE | `a_walk_is_covered_and_recorded` test; circle `3AqwQxnf…` in [PROOF.md](PROOF.md): covered $400, shortfall $0 |
| Walking costs twice what you took from your credit line. | REPRODUCIBLE | `defaults_cost_twice_what_they_took` (Rust) and the same case in `math.test.ts` |
| Anyone can pay a member's turn with a plain token transfer into the seat's inbox; the member signs nothing. | REPRODUCIBLE + VERIFIED-LIVE | `turns_paid_from_the_seat_inbox` test; [PROOF.md](PROOF.md) (rounds paid by a relative's transfer) |
| One Seeker Genesis Token can hold only one seat in a Seeker-gated circle. | REPRODUCIBLE | `seeker_gate` test (Token-2022 group-member extension parsed on-chain). Not live on devnet: the SGT exists only on mainnet |
| Honest members lose $1.68 per $100 vs $3.76 in a plain circle (−55.4%). | MODELED | [`results/sim-summary.md`](results/sim-summary.md), `npx tsx sim/run.ts`, 20,000 circles per cell, seeded |
| The first-turn taker gets 97.9% of the pot up front vs 10.9% under full collateral. | MODELED | same |
| The demo circle pays the visitor and four resident members with real transactions. | VERIFIED-LIVE | the demo feed links every transaction |

## Not claimed

- **Not claimed: that nobody ever loses.** Credit is unsecured by design; a member with credit who hits hardship can leave a gap the reserve does not fully fill. In the model, when nobody walks, Hazelnotch's losses are only modestly below a plain circle's.
- **Not claimed: mainnet.** Everything runs on devnet with a test dollar mint.
- **Not claimed: real circles.** The members in the demo (Ada, Kofi, Bo, Chidi, Lucía) are wallets run by the demo server so a visitor can play a full circle in two minutes. Their histories are real on-chain records produced by earlier demo circles.
- **Not claimed: identity.** A fresh wallet has no history and so no credit; Hazelnotch prices risk from behaviour, not identity. Sybil resistance comes from the Seeker gate on phones, not from KYC.
- **Not claimed: that the model matches the program exactly.** The model refunds a member who leaves before their turn at par at the end; the program forfeits their pot to the honest members.
