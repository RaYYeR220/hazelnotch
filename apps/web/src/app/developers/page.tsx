import type { Metadata } from 'next';
import { Nav } from '@/components/Nav';
import { deployment, explorer } from '@/lib/deployment';
import styles from './dev.module.css';

export const metadata: Metadata = { title: 'SDK — Hazelnotch' };

const IXS: [string, string][] = [
  ['create_circle', 'Host opens a circle: stablecoin mint, contribution, 2–12 seats, round length, optional Seeker gate.'],
  ['join_circle', 'Take a seat. Creates your member record the first time. On Seeker-gated circles, proves one Seeker Genesis Token per seat.'],
  ['vouch', 'Escrow cash behind someone’s seat before the circle starts. Counts like credit for them; covers their turns if they walk.'],
  ['start_circle', 'Fix the payout order: earned credit plus vouched cash, highest first.'],
  ['contribute', 'Pay this round’s turn. Late payments are recorded as late.'],
  ['close_round', 'Permissionless crank. Auto-pays turns from holdbacks, covers misses (holdback → vouch → reserve), splits the pot for this round’s recipient.'],
  ['seal_seat', 'Permissionless. Refunds leftover holdback and the reserve share and updates the member record. Money never waits on the attestation.'],
  ['write_notch', 'Permissionless. Writes the sealed seat’s notch through a CPI to the Solana Attestation Service, signed by the program PDA.'],
  ['pay_from_inbox', 'Permissionless. Credits one turn from the seat’s inbox — a token account owned by the seat that anyone can pay into (a relative, an exchange, Pollar).'],
  ['withdraw_inbox', 'The member takes back whatever is left in their seat’s inbox.'],
  ['release_vouch', 'Permissionless. Returns whatever part of a vouch was not spent covering a walk.'],
  ['refund_forming_vouch', 'Returns a vouch from a circle that never started: the host any time, anyone after three days.'],
];

const SCHEMA: [string, string, string][] = [
  ['subject', 'VecU8 (32)', 'member wallet'],
  ['circle', 'VecU8 (32)', 'circle account'],
  ['turns_kept', 'U16', 'turns paid on time (including turns paid from holdback)'],
  ['turns_due', 'U16', 'seats in the circle'],
  ['paid', 'U64', 'total paid in, 6-decimal dollars'],
  ['credit_line', 'U64', 'member’s credit line after this circle'],
  ['upfront_bps', 'U16', 'share of their pot paid up front'],
  ['defaulted', 'Bool', 'walked away from at least one turn'],
  ['sealed_at', 'I64', 'unix time the seat was sealed'],
];

const CODE = `import { createSolanaRpc } from '@solana/kit';
import { fetchNotches, summarize, splitPot } from '@hazelnotch/sdk';

const rpc = createSolanaRpc('https://api.devnet.solana.com');
const notches = await fetchNotches(rpc, wallet, {
  schema:   '${deployment.sasSchema}',
  attester: '${deployment.attester}',   // the only key that can sign a notch
});

const s = summarize(notches);
// s.turnsKept / s.turnsDue, s.defaults, s.paid, s.creditLine

// What would this member take home as the first turn of a 5 × $20 circle?
splitPot({ pot: 100_000_000n, size: 5, round: 0, contribution: 20_000_000n,
           availableCredit: s.creditLine, vouchFree: 0n, feeBps: 100 }).upfront;`;

export default function Developers() {
  const addresses: [string, string][] = [
    ['Program', deployment.program],
    ['Config', deployment.config],
    ['Attester PDA', deployment.attester],
    ['SAS program', deployment.sasProgram],
    ['SAS credential', deployment.sasCredential],
    ['SAS schema', deployment.sasSchema],
    ['Test dollar mint', deployment.testUsdMint],
  ];
  return (
    <>
      <Nav />
      <main className={styles.page}>
        <section className={styles.top}>
          <p className={styles.eyebrow}>SDK · program · schema</p>
          <h1>Price trust from a wallet in one call.</h1>
          <p className={styles.lead}>
            A notch is a Solana Attestation Service record. The schema is public, the signer is the Hazelnotch program&apos;s own PDA, and the reader is a
            single <code>getProgramAccounts</code>. The TypeScript SDK wraps it on <code>@solana/kit</code> 8, with a Codama-generated client for every
            instruction.
          </p>
        </section>

        <section className={styles.block}>
          <h2>Read a wallet&apos;s notches</h2>
          <pre className={styles.code}>{CODE}</pre>
        </section>

        <section className={styles.block}>
          <h2>Notch schema</h2>
          <div className={styles.table}>
            {SCHEMA.map(([f, t, d]) => (
              <div key={f} className={styles.tr}>
                <code>{f}</code>
                <span className={styles.mono}>{t}</span>
                <span>{d}</span>
              </div>
            ))}
          </div>
          <p className={styles.note}>
            Attestation address = PDA of <code>[&quot;attestation&quot;, credential, schema, seat]</code> under the SAS program: one notch per seat,
            derivable by anyone who knows the circle and the member.
          </p>
        </section>

        <section className={styles.block}>
          <h2>Instructions</h2>
          <div className={styles.table}>
            {IXS.map(([n, d]) => (
              <div key={n} className={styles.tr2}>
                <code>{n}</code>
                <span>{d}</span>
              </div>
            ))}
          </div>
        </section>

        <section className={styles.block}>
          <h2>Addresses (devnet)</h2>
          <div className={styles.table}>
            {addresses.map(([k, v]) => (
              <div key={k} className={styles.tr2}>
                <span>{k}</span>
                <a className={styles.mono} href={explorer.account(v)} target="_blank" rel="noreferrer">
                  {v}
                </a>
              </div>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
