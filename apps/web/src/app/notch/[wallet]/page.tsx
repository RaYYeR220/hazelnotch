import Link from 'next/link';
import type { Metadata } from 'next';
import { isAddress, type Address } from '@solana/kit';
import {
  availableCredit,
  configPda,
  creditLine,
  fetchConfig,
  fetchMaybeMember,
  fetchNotches,
  memberPda,
  splitPot,
  summarize,
  usd,
} from '@hazelnotch/sdk';
import { botNames, engineEnv } from '@/lib/server';
import { deployment, explorer } from '@/lib/deployment';
import styles from './notch.module.css';

export const metadata: Metadata = { title: 'Notch passport — Hazelnotch' };

const C = 20_000_000n;

export default async function NotchPage({ params }: PageProps<'/notch/[wallet]'>) {
  const { wallet } = await params;
  if (!isAddress(wallet)) return <main className={styles.page}>Not a Solana address.</main>;
  const env = await engineEnv();
  const rpc = env.conn.rpc;
  const [notches, cfg, rec, names] = await Promise.all([
    fetchNotches(rpc, wallet as Address, { schema: deployment.sasSchema, attester: deployment.attester }),
    fetchConfig(rpc, await configPda()),
    fetchMaybeMember(rpc, await memberPda(wallet as Address)),
    botNames(),
  ]);
  const s = summarize(notches);
  const r = rec.exists ? rec.data : null;
  const line = r ? creditLine(r.paidOnTime, r.defaultedAmount, cfg.data) : 0n;
  const free = r ? availableCredit(line, r.creditInUse) : 0n;
  const firstTurn = splitPot({ pot: 5n * C, size: 5, round: 0, contribution: C, availableCredit: free, vouchFree: 0n, feeBps: cfg.data.feeBps });
  const fresh = splitPot({ pot: 5n * C, size: 5, round: 0, contribution: C, availableCredit: 0n, vouchFree: 0n, feeBps: cfg.data.feeBps });
  const name = names[wallet];

  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <Link href="/" className={styles.brand}>
          Hazelnotch
        </Link>
        <Link href="/demo" className={styles.navLink}>
          Run a circle
        </Link>
      </header>

      <section className={styles.top}>
        <p className={styles.eyebrow}>Notch passport{name ? ` · ${name}` : ''}</p>
        <h1 className={styles.title}>
          {s.circles === 0 ? 'No notches yet.' : `${s.turnsKept} of ${s.turnsDue} turns kept across ${s.circles} circle${s.circles === 1 ? '' : 's'}.`}
        </h1>
        <p className={styles.wallet}>
          <a href={explorer.account(wallet)} target="_blank" rel="noreferrer">
            {wallet}
          </a>
        </p>
      </section>

      <section className={styles.cards}>
        <div className={styles.card}>
          <span className={styles.label}>Credit line</span>
          <span className={styles.value}>{usd(line, 0)}</span>
          <span className={styles.sub}>
            50% of every dollar paid on time{r && r.defaultedAmount > 0n ? `, minus 2× the ${usd(r.defaultedAmount, 0)} walked away from` : ''}
          </span>
        </div>
        <div className={styles.card}>
          <span className={styles.label}>Next first-turn pot ($100)</span>
          <span className={styles.value}>{usd(firstTurn.upfront, 0)} up front</span>
          <span className={styles.sub}>
            {usd(firstTurn.holdback, 0)} held back to pay the remaining turns · a newcomer gets {usd(fresh.upfront, 0)}
          </span>
        </div>
        <div className={styles.card}>
          <span className={styles.label}>Record</span>
          <span className={styles.value}>{s.defaults === 0 ? 'clean' : `${s.defaults} default${s.defaults > 1 ? 's' : ''}`}</span>
          <span className={styles.sub}>
            {usd(s.paid, 0)} paid in · {Math.round(s.onTimeRate * 100)}% of turns on time
          </span>
        </div>
      </section>

      <section className={styles.list}>
        <div className={styles.listHead}>
          <span>Notches</span>
          <span className={styles.mono}>Solana Attestation Service · schema {deployment.sasSchema.slice(0, 4)}…</span>
        </div>
        {notches.length === 0 && <p className={styles.empty}>Finish a circle to cut your first notch.</p>}
        {notches.map((n) => (
          <div key={n.address} className={`${styles.row} ${n.defaulted ? styles.bad : ''}`}>
            <span className={styles.ticks} aria-label={`${n.turnsKept} of ${n.turnsDue} kept`}>
              {Array.from({ length: n.turnsDue }, (_, i) => (
                <i key={i} className={i < n.turnsKept ? styles.kept : styles.missed} />
              ))}
            </span>
            <span>
              {n.defaulted ? 'Walked' : 'Kept'} · {n.turnsKept}/{n.turnsDue} turns · {usd(n.paid, 0)} paid
            </span>
            <span className={styles.mono}>{(n.upfrontBps / 100).toFixed(0)}% of pot up front</span>
            <span className={styles.mono}>credit after {usd(n.creditLine, 0)}</span>
            <span className={styles.mono}>{new Date(n.sealedAt * 1000).toISOString().slice(0, 16).replace('T', ' ')}</span>
            <a className={styles.mono} href={explorer.account(n.address)} target="_blank" rel="noreferrer">
              attestation ↗
            </a>
          </div>
        ))}
      </section>

      <section className={styles.lender}>
        <h2>Any app can read this.</h2>
        <p>
          Each notch is an attestation in the Solana Attestation Service. The credential lists one authorized signer: this program&apos;s own PDA
          (<code>{deployment.attester}</code>). Nobody — including us — can write a notch by hand, and a lender, a landlord or another circle app can
          read the same record without asking anyone.
        </p>
        <pre className={styles.code}>{`import { fetchNotches, summarize } from '@hazelnotch/sdk';

const notches = await fetchNotches(rpc, '${wallet.slice(0, 8)}…', {
  schema: '${deployment.sasSchema}',
  attester: '${deployment.attester}',
});
summarize(notches); // { circles, turnsKept, turnsDue, defaults, creditLine, … }`}</pre>
      </section>
    </main>
  );
}
