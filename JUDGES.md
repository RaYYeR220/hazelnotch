# Review Hazelnotch in five minutes

1. **Run a circle (2–3 min).** Open [hazelnotch.vercel.app/demo](https://hazelnotch.vercel.app/demo) and press **Take a seat**. The page makes a devnet wallet in your browser, funds it with devnet SOL and test dollars, and you sign the join yourself. Pay your turns with **Pay my $200 turn**. Watch:
   - the payout order fixed by trust (Ada and Kofi first, Bo backed by Chidi's $400 vouch, Lucía and you — no history — last);
   - each round's split on the right: what the taker got **up front** and what was **held back** to pay their remaining turns;
   - Bo taking the pot and walking: his next turn is paid from his own holdback, the rest from Chidi's vouch, and *Short in a pot so far* stays **$0**;
   - the feed: every line links to the transaction on Solana Explorer.

   Let a timer run out instead of paying to see your own turn covered — and the default written into your notch. Or press **A relative pays** (a plain token transfer from someone outside the circle into your seat's inbox) or **Pay by email (Pollar)**: the circle credits the turn and you sign nothing.

2. **Open a notch passport.** [Ada's passport](https://hazelnotch.vercel.app/notch/G87zqReBxAaeGh2g9DAGpbbWsifHFTu7EQhCWbr39U1Z) (or your own, linked at the end of the demo): credit line, what her next first-turn pot would pay, and every notch with a link to the attestation in the Solana Attestation Service.

3. **Check that only the program can write a notch.** Open the [SAS credential](https://explorer.solana.com/address/n1EY7QHa3FpVNhLHZnw5byBjXp96H1suWLVrgs9kBCF?cluster=devnet): its authorized signer list has one entry, the program's PDA [`3Knmim1H…`](https://explorer.solana.com/address/3Knmim1HRmFFqBVWVLcSPxesvQz4VQcdxqN2cif3JK3j?cluster=devnet). The write happens in `write_notch` ([`programs/hazelnotch/src/lib.rs`](programs/hazelnotch/src/lib.rs), via [`sas.rs`](programs/hazelnotch/src/sas.rs)) — separate from `seal_seat`, which moves the money, so no attestation can ever hold a refund hostage.

4. **Read the payout rule.** [`programs/hazelnotch/src/math.rs`](programs/hazelnotch/src/math.rs) — `split_pot` and `cover_missing`, 40 lines with their unit tests. The same arithmetic is mirrored in [`packages/sdk/src/math.ts`](packages/sdk/src/math.ts) so the app shows the exact numbers before anyone signs.

5. **Tests.**
   ```bash
   cargo test -p hazelnotch --lib                               # 12 unit tests
   cargo +1.97.1 test -p hazelnotch-tests -- --test-threads 1   # 10 full-circle tests in LiteSVM, real SAS binary
   npm run test -w @hazelnotch/sdk                               # 6 tests: TypeScript math matches the program
   ```

6. **Numbers.** The table at the top of the [README](README.md#numbers) is rendered from [`results/`](results) by a script. The model and all of its assumptions are in [`results/sim-summary.md`](results/sim-summary.md); [CLAIMS.md](CLAIMS.md) says which statements are live, reproducible or modeled; [PROOF.md](PROOF.md) lists every transaction of a full circle.

7. **Phone.** The Android app ([`apps/mobile`](apps/mobile)) connects and signs through Seeker Connect / Mobile Wallet Adapter, runs the same demo circle, shows the passport, and joins or vouches by QR. The APK is attached to the [v0.1.0 release](https://github.com/RaYYeR220/hazelnotch/releases/tag/v0.1.0) (arm64 for phones, universal for emulators).
