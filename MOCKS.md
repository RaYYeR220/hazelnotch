# What is real and what is simulated

| Part | Real | Simulated / test |
|---|---|---|
| Program, PDAs, payouts, holdbacks, vouches, defaults | Real program on devnet | — |
| Notches | Real Solana Attestation Service records on devnet, written by the program | — |
| Money | Real SPL token transfers | The token is a test dollar mint we control on devnet (6 decimals). The program also accepts Circle's devnet USDC. |
| Demo members (Ada, Kofi, Bo, Chidi, Lucía) | Real wallets with real on-chain records | Their keys are held by the demo server so a visitor can play a full circle alone. Bo is scripted to stop paying after he takes the pot; everyone else pays on time. A new "Lucía" wallet is created for every circle. |
| The visitor's wallet | Real keypair, signs its own transactions in the browser | Kept in the browser's local storage, devnet only. |
| Round length | Real deadlines enforced by the program | 25 seconds (45 on the phone) instead of a week, so a circle fits in a few minutes. |
| The crank (closing rounds, sealing seats, releasing vouches) | Permissionless instructions; anyone can send them | The demo server sends them for convenience. |
| Seeker Genesis Token gate | Real check in the program, tested in LiteSVM | Not exercised live: SGTs exist on mainnet only. |
| Loss and up-front figures in the README | — | Monte Carlo model ([`sim/`](sim), [`results/sim-summary.md`](results/sim-summary.md)). |
