'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './PassportCard.module.css';

// Example member, 5-seat circles at $20 a round. Credit = 50% of what was paid
// on time; it updates when a circle seals. Next first-turn pot ($100):
// up front = 99 − (80 − min(80, credit)) → $50 of credit: $69, $100: $99.
type Phase = 'due' | 'paying' | 'paid' | 'sealed';

function useRoll(target: number, ms = 520) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const a = from.current;
    if (a === target) return;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setV(Math.round(a + (target - a) * e));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function PassportCard({ attester }: { attester: string }) {
  const [phase, setPhase] = useState<Phase>('due');
  const [secs, setSecs] = useState(14);
  const [credit, setCredit] = useState(50);
  const [hot, setHot] = useState(false);
  const [dim, setDim] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; html: React.ReactNode } | null>(null);
  const busy = useRef(false);
  const clicked = useRef(false);
  const holdUntil = useRef(0);
  const alive = useRef(true);

  const up = credit >= 100 ? 99 : 69;
  const held = credit >= 100 ? 0 : 30;
  const creditShown = useRoll(credit);
  const upShown = useRoll(up, 500);
  const heldShown = useRoll(held, 500);

  const keepTurn = async () => {
    if (busy.current) return;
    busy.current = true;
    setPhase('paying');
    await sleep(560);
    setPhase('paid');
    await sleep(660);
    setPhase('sealed');
    await sleep(420);
    setHot(true);
    setCredit(100);
    await sleep(1300);
    setHot(false);
    busy.current = false;
  };

  useEffect(() => {
    alive.current = true;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setPhase('sealed');
      setCredit(100);
      return;
    }
    (async () => {
      while (alive.current) {
        setPhase('due');
        setCredit(50);
        clicked.current = false;
        for (let s = 14; s >= 11 && !clicked.current && alive.current; s--) {
          setSecs(s);
          await sleep(500);
        }
        if (!clicked.current) await keepTurn();
        else while (busy.current) await sleep(100);
        await sleep(2600);
        while (performance.now() < holdUntil.current) await sleep(300);
        setDim(true);
        await sleep(300);
        setDim(false);
      }
    })();
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notchState = (i: number): 'sealed' | 'pend' | 'fresh' | 'empty' => {
    if (i < 4) return phase === 'sealed' ? 'sealed' : 'pend';
    if (phase === 'paid') return 'fresh';
    if (phase === 'sealed') return 'sealed';
    return 'empty';
  };

  const showTip = (e: React.MouseEvent, circle: string, turn: number, st: string) => {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const html =
      st === 'empty' ? (
        <>
          <b>
            {circle} · turn {turn} of 5
          </b>
          <br />
          not due yet
        </>
      ) : st === 'sealed' ? (
        <>
          <b>
            {circle} · turn {turn} of 5
          </b>{' '}
          · $20 paid on time
          <br />
          <span className={styles.s}>Signed · SAS attestation</span> for this seat
          <br />
          <code>signer: program PDA {attester.slice(0, 4)}…{attester.slice(-4)}</code>
        </>
      ) : (
        <>
          <b>
            {circle} · turn {turn} of 5
          </b>{' '}
          · $20 paid on time
          <br />
          signed into the seat&apos;s attestation when the circle seals
        </>
      );
    setTip({ x: b.left + b.width / 2, y: b.top, html });
  };

  const Notches = ({ circle, states }: { circle: string; states: string[] }) => (
    <div className={styles.notches}>
      {states.map((st, i) => (
        <span
          key={i}
          className={`${styles.notch} ${styles[st] ?? ''}`}
          onMouseEnter={(e) => showTip(e, circle, i + 1, st)}
          onMouseLeave={() => setTip(null)}
        >
          <svg width="12" height="30" viewBox="0 0 12 30">
            <line x1="6" y1="2" x2="6" y2="28" className={st === 'fresh' ? styles.cut : ''} />
          </svg>
        </span>
      ))}
    </div>
  );

  return (
    <div className={`${styles.pp} ${dim ? styles.dim : ''}`} aria-label="Example notch passport">
      <div className={styles.head}>
        <div className={styles.mk}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="6" r="3" fill="none" stroke="#a3a29c" strokeWidth="1.3" />
            <path d="M2.5 14c.8-2.6 2.9-4 5.5-4s4.7 1.4 5.5 4" fill="none" stroke="#a3a29c" strokeWidth="1.3" />
          </svg>
        </div>
        <div>
          <div className={styles.t}>Notch passport</div>
          <div className={styles.w}>7xKq…3fPa</div>
        </div>
        <div className={styles.net}>
          <i />
          devnet
        </div>
      </div>

      <div className={styles.credit}>
        <div>
          <div className={styles.l}>Credit line</div>
          <div className={`${styles.v} ${hot ? styles.hot : ''}`}>${creditShown}</div>
        </div>
        <div className={styles.n}>
          50% of what you&apos;ve
          <br />
          paid on time
        </div>
      </div>

      <div className={styles.circles}>
        <div className={styles.row}>
          <div className={styles.rowT}>
            <span className={styles.nm}>tanda</span>
            <span className={styles.meta}>5 × $20 · took turn 1, $19 up front</span>
            <span className={`${styles.chip} ${styles.signed}`}>Signed · SAS attestation</span>
          </div>
          <div className={styles.rowB}>
            <Notches circle="tanda" states={['sealed', 'sealed', 'sealed', 'sealed', 'sealed']} />
            <span className={styles.kept}>5 of 5 kept</span>
          </div>
        </div>
        <div className={styles.row}>
          <div className={styles.rowT}>
            <span className={styles.nm}>chama</span>
            <span className={styles.meta}>5 × $20 · took turn 1, $69 up front</span>
            {phase === 'sealed' ? (
              <span className={`${styles.chip} ${styles.signed}`}>Signed · SAS attestation</span>
            ) : (
              <span className={`${styles.chip} ${styles.due}`}>
                <i />
                turn 5 due · 0:{String(secs).padStart(2, '0')}
              </span>
            )}
          </div>
          <div className={styles.rowB}>
            <Notches circle="chama" states={[0, 1, 2, 3, 4].map(notchState)} />
            <span className={styles.kept}>{phase === 'due' || phase === 'paying' ? '4 of 5 kept' : '5 of 5 kept'}</span>
          </div>
          <button
            className={`${styles.keep} ${phase === 'paying' ? styles.press : ''} ${phase === 'paid' || phase === 'sealed' ? styles.done : ''}`}
            disabled={phase !== 'due'}
            onClick={() => {
              clicked.current = true;
              holdUntil.current = performance.now() + 6000;
              keepTurn();
            }}
          >
            {phase === 'due' && (
              <>
                Keep this turn <span className={styles.mono}>$20</span>
              </>
            )}
            {phase === 'paying' && (
              <>
                Paying <span className={styles.mono}>$20 · devnet</span>
              </>
            )}
            {(phase === 'paid' || phase === 'sealed') && 'Paid $20 on time'}
          </button>
        </div>
      </div>

      <div className={styles.next}>
        <div className={styles.nextT}>
          <span>
            <b>Your next pot</b> · turn 1 of a $100 circle
          </span>
          <span>{credit >= 100 ? 'with $100 of credit' : 'after this circle seals'}</span>
        </div>
        <div className={styles.meter} aria-hidden="true">
          <div className={styles.mUp} style={{ flexBasis: `${up}%` }} />
          <div className={styles.mHb} style={{ flexBasis: `${held}%` }} />
          <div className={styles.mFee} style={{ flexBasis: '1%' }} />
        </div>
        <div className={styles.legend}>
          <div className={styles.u}>
            <b>${upShown}</b>up front
          </div>
          <div>
            <b>${heldShown}</b>held back, pays your coming turns
          </div>
          <div className={styles.f}>
            <b>$1</b>reserve
          </div>
        </div>
      </div>
      <div className={styles.exm}>example member · 5-person circles at $20 a round</div>
      {tip && (
        <div className={styles.tip} style={{ left: tip.x, top: tip.y }}>
          {tip.html}
        </div>
      )}
    </div>
  );
}
