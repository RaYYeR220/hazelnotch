import Link from 'next/link';
import { configPda, fetchConfig } from '@hazelnotch/sdk';
import { Nav } from '@/components/Nav';
import { PassportCard } from '@/components/PassportCard';
import { engineEnv } from '@/lib/server';
import { deployment, explorer } from '@/lib/deployment';
import numbers from '@/lib/numbers.json';
import styles from './home.module.css';

export const revalidate = 60;

const NAMES: [string, string][] = [
  ['tanda', 'Mexico · Central America'],
  ['junta', 'Peru · Bolivia'],
  ['pandero', 'Peru'],
  ['consórcio', 'Brazil'],
  ['ajo', 'Nigeria'],
  ['esusu', 'Nigeria'],
  ['tontine', 'Togo'],
  ['chama', 'Kenya'],
  ['merry-go-round', 'Kenya · Uganda'],
  ['ekub', 'Ethiopia'],
  ['chilimba', 'Zambia'],
  ['gameya', 'Egypt'],
  ['stokvel', 'South Africa'],
  ['hui', 'China · Taiwan'],
  ['chit fund', 'India'],
  ['committee', 'Pakistan'],
  ['arisan', 'Indonesia'],
  ['pia huay', 'Thailand'],
  ['tanomoshi', 'Japan'],
  ['kasa', 'Ukraine'],
];

async function liveCounts() {
  try {
    const env = await engineEnv();
    const cfg = await fetchConfig(env.conn.rpc, await configPda());
    return { circles: Number(cfg.data.circlesCreated), notches: Number(cfg.data.notchesWritten) };
  } catch {
    return null;
  }
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export default async function Home() {
  const counts = await liveCounts();
  const n = numbers;
  return (
    <>
      <Nav />
      <main>
        <section className={styles.hero}>
          <div className={styles.grid}>
            <div>
              <p className={styles.eyebrow}>
                <b>Notch passport</b>
                <span>One record for every savings circle you join</span>
              </p>
              <h1 className={styles.h1}>
                Your good name, <span>in every circle.</span>
              </h1>
              <p className={styles.sub}>
                Pay your turn on time and Hazelnotch signs a notch for it on Solana. Join any circle, anywhere, and your notches come with you: an
                earlier turn, and more of the pot in your hand.
              </p>
              <div className={styles.ctas}>
                <Link className={styles.primary} href="/demo">
                  Run a circle
                </Link>
                <Link className={styles.ghost} href="/notch/G87zqReBxAaeGh2g9DAGpbbWsifHFTu7EQhCWbr39U1Z">
                  See a notch
                </Link>
              </div>
              <p className={styles.proof}>
                <i />
                Live on Solana devnet
                {counts ? ` · ${counts.circles} circles · ${counts.notches} notches` : ''} signed with the Solana Attestation Service
              </p>
            </div>
            <PassportCard attester={deployment.attester} />
          </div>
        </section>

        <section className={styles.how} id="how">
          <div className={styles.wrap}>
            <div className={styles.steps}>
              <div>
                <span className={styles.k}>01</span>
                <h3>A notch for every kept turn</h3>
                <p>Each $20 you pay on time adds $10 to your credit line: half of what you&apos;ve paid, capped at $500. Walking away costs twice what you took.</p>
              </div>
              <div>
                <span className={styles.k}>02</span>
                <h3>More of the pot, up front</h3>
                <p>
                  When you take the pot, whatever you still owe that your credit doesn&apos;t cover is held back and pays your coming turns. First circle:
                  $19 of a $100 pot in your hand. With $50 of credit: $69. With $100: $99.
                </p>
              </div>
              <div>
                <span className={styles.k}>03</span>
                <h3>Signed by the program, readable by anyone</h3>
                <p>
                  When a circle seals, every seat gets one Solana Attestation Service record. Its only authorized signer is the Hazelnotch program, so
                  nobody can write one by hand — and any app can read it.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.names}>
          <div className={styles.wrap}>
            <div className={styles.namesHead}>
              <h2>Every country at this hackathon has a word for it.</h2>
              <p>
                Five to twelve people put in the same amount each week; each week one of them takes the whole pot. It&apos;s the oldest credit system
                there is — and the trust it builds has never been able to leave the room.
              </p>
            </div>
            <ul className={styles.nameList}>
              {NAMES.map(([name, where]) => (
                <li key={name}>
                  <span>{name}</span>
                  <em>{where}</em>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={styles.numbers}>
          <div className={styles.wrap}>
            <div className={styles.numbersHead}>
              <h2>Half the losses of a plain circle. Nine times the cash of full collateral.</h2>
              <p>
                The same {n.circlesPerCell.toLocaleString('en-US')} simulated circles of 8 × $50 under three rules: members with a few circles behind
                them, 10% who would walk with the pot if it paid, 2% hardship each round.{' '}
                <a href="https://github.com/RaYYeR220/hazelnotch/blob/main/results/sim-summary.md" target="_blank" rel="noreferrer">
                  Assumptions and every other case →
                </a>
              </p>
            </div>
            <div className={styles.table}>
              <div className={styles.tr}>
                <span />
                <span>Plain circle</span>
                <span>Full collateral</span>
                <span className={styles.us}>Hazelnotch</span>
              </div>
              <div className={styles.tr}>
                <span>Honest members lose, per $100</span>
                <span>${n.honestLossPer100.naive.toFixed(2)}</span>
                <span>${n.honestLossPer100.collateral.toFixed(2)}</span>
                <span className={styles.us}>${n.honestLossPer100.hazelnotch.toFixed(2)}</span>
              </div>
              <div className={styles.tr}>
                <span>First turn, up front</span>
                <span>{pct(n.firstTurnUpfront.naive)}</span>
                <span>{pct(n.firstTurnUpfront.collateral)}</span>
                <span className={styles.us}>{pct(n.firstTurnUpfront.hazelnotch)}</span>
              </div>
            </div>
            <p className={styles.live}>
              <i />
              On devnet: a member took the pot and walked. Their next turn came out of their own holdback, the ${Number(BigInt(n.e2e.covered)) / 1e6}{' '}
              after that out of a friend&apos;s vouch, and the honest members were short ${Number(BigInt(n.e2e.shortfall)) / 1e6}.{' '}
              <a href={explorer.account(n.e2e.circle)} target="_blank" rel="noreferrer">
                See the circle →
              </a>
            </p>
          </div>
        </section>

        <section className={styles.lenders}>
          <div className={styles.wrap}>
            <div>
              <h2>A landlord, a lender or another app can read it in one call.</h2>
              <p>
                Notches are ordinary Solana Attestation Service records under a public schema. No API key, no permission, no Hazelnotch server in the
                way.
              </p>
              <Link className={styles.ghost} href="/developers">
                Read the SDK
              </Link>
            </div>
            <pre className={styles.code}>{`import { fetchNotches, summarize } from '@hazelnotch/sdk';

const notches = await fetchNotches(rpc, wallet, {
  schema:   '${deployment.sasSchema}',
  attester: '${deployment.attester}',
});

summarize(notches);
// { circles: 4, turnsKept: 15, turnsDue: 15,
//   defaults: 0, creditLine: 150_000_000n, … }`}</pre>
          </div>
        </section>
      </main>
      <footer className={styles.foot}>
        <div className={styles.wrap}>
          <span>Named after hazelwood tally sticks: a notch for every payment, split down the middle so both sides kept a matching half.</span>
          <span className={styles.links}>
            <a href={explorer.account(deployment.program)} target="_blank" rel="noreferrer">
              Program
            </a>
            <a href={explorer.account(deployment.sasSchema)} target="_blank" rel="noreferrer">
              SAS schema
            </a>
            <a href="https://github.com/RaYYeR220/hazelnotch" target="_blank" rel="noreferrer">
              GitHub
            </a>
          </span>
        </div>
      </footer>
    </>
  );
}
