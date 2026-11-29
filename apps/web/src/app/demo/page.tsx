'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { Address, KeyPairSigner } from '@solana/kit';
import { CircleRing } from '@/components/CircleRing';
import { Nav } from '@/components/Nav';
import { PollarPay, POLLAR_KEY } from '@/components/PollarPay';
import { seatPda } from '@hazelnotch/sdk';
import { api, browserWallet, dollars, joinCircle, payTurn, type Resident, type Snapshot } from '@/lib/client';
import { explorer } from '@/lib/deployment';
import styles from './demo.module.css';

type Plan = { circle: Address; walker: Address; voucher: Address };
type FeedItem = { id: string; text: string; sig?: string; tone?: 'good' | 'warn' | 'bad' };

const PLAN_KEY = 'hazelnotch.demo-plan.v1';

/** Turn RPC / program errors into something a person can act on. */
function friendly(e: unknown): string {
  const m = String((e as Error)?.message ?? e);
  if (/AlreadyPaid|0x177d|6013/.test(m)) return 'Already paid for this round.';
  if (/HoldbackCovers|0x177e|6014/.test(m)) return 'This round is already paid from your held-back pot.';
  if (/NotActive|6009|SeatDefaulted|6015|-32002|simulat/i.test(m)) return 'The round moved on before your payment landed. You can pay the next one.';
  if (/blockhash|BLOCK_HEIGHT|expired/i.test(m)) return 'The network was slow and the transaction expired. Try again.';
  if (/fetch failed|429|503|Too Many/i.test(m)) return 'Devnet is busy for a moment. Try again in a few seconds.';
  return m.length > 140 ? `${m.slice(0, 140)}…` : m;
}

export default function DemoPage() {
  const [wallet, setWallet] = useState<KeyPairSigner | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [residents, setResidents] = useState<Resident[] | null>(null);
  const [inbox, setInbox] = useState<{ inbox: Address; seat: Address } | null>(null);
  const seen = useRef(new Set<string>());
  const ticking = useRef(false);

  useEffect(() => {
    browserWallet().then(setWallet);
    api.residents().then((r) => Array.isArray(r) && setResidents(r)).catch(() => {});
    // Finish any circle an earlier visitor walked away from (best effort).
    if (!sessionStorage.getItem(PLAN_KEY)) fetch('/api/demo/janitor', { method: 'POST' }).catch(() => {});
    const saved = sessionStorage.getItem(PLAN_KEY);
    if (saved) setPlan(JSON.parse(saved));
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 500);
    return () => clearInterval(t);
  }, []);

  const push = useCallback((item: FeedItem) => {
    if (seen.current.has(item.id)) return;
    seen.current.add(item.id);
    setFeed((f) => [item, ...f].slice(0, 60));
  }, []);

  const nameOf = useCallback(
    (prefix: string, s: Snapshot | null) => {
      const m = s?.members.find((x) => x.wallet.startsWith(prefix));
      if (!m) return prefix;
      return m.wallet === wallet?.address ? 'You' : (m.name ?? prefix);
    },
    [wallet],
  );

  const describe = useCallback(
    (action: string, s: Snapshot): FeedItem | null => {
      const parts = action.split(':');
      const kind = parts[0];
      const sig = parts[parts.length - 1];
      if (action.includes('skipped') || sig.length < 60) return null;
      if (kind === 'start') return { id: sig, sig, text: 'Circle started. Payout order fixed by trust: earned credit plus vouched cash, highest first.' };
      if (kind === 'pay') return { id: sig, sig, text: `${nameOf(parts[1], s)} paid this round's $${Number(BigInt(s.contribution)) / 1e6}.` };
      if (kind === 'close') {
        const r = Number(parts[1]);
        const taker = s.members.find((m) => m.wallet === s.order[r]);
        const who = taker ? (taker.wallet === wallet?.address ? 'You' : (taker.name ?? taker.wallet.slice(0, 4))) : 'Someone';
        if (taker?.seat?.defaulted && BigInt(taker.seat.received) === 0n)
          return { id: sig, sig, tone: 'warn', text: `Round ${r + 1} closed. ${who} had walked, so the pot went to the circle's reserve.` };
        const held = taker?.seat ? BigInt(taker.seat.pot) - BigInt(taker.seat.received) - (BigInt(taker.seat.pot) * BigInt(s.feeBps)) / 10_000n : 0n;
        return {
          id: sig,
          sig,
          tone: 'good',
          text: `Round ${r + 1} closed. ${who} took ${taker?.seat ? dollars(taker.seat.received) : '?'} up front; ${dollars(held > 0n ? held : 0n)} held back to pay their remaining turns.`,
        };
      }
      if (kind === 'inbox') {
        const who = nameOf(parts[1], s);
        return {
          id: sig,
          sig,
          tone: 'good',
          text: who === 'You' ? 'Your turn was paid from your seat’s inbox — you signed nothing.' : `${who}'s turn was paid from their seat's inbox.`,
        };
      }
      if (kind === 'notch') return { id: sig, sig, text: `Notch written for ${nameOf(parts[1], s)} through the Solana Attestation Service.` };
      if (kind === 'seal') {
        const who = nameOf(parts[1], s);
        return {
          id: sig,
          sig,
          text:
            who === 'You'
              ? 'Your seat settled: leftover holdback and your share of the reserve paid back.'
              : `${who}'s seat settled: leftover holdback and their share of the reserve paid back.`,
        };
      }
      if (kind === 'release-vouch') return { id: sig, sig, text: `Chidi's vouch for ${nameOf(parts[1], s)} settled: whatever covered the walk is gone, the rest went back.` };
      return null;
    },
    [nameOf, wallet],
  );

  // Turn the crank every few seconds while the circle runs.
  useEffect(() => {
    if (!plan) return;
    let stop = false;
    const loop = async () => {
      while (!stop) {
        if (!ticking.current) {
          ticking.current = true;
          try {
            const r = await api.tick(plan.circle, plan.walker);
            setSnap(r.snapshot);
            for (const a of r.actions) {
              const item = describe(a, r.snapshot);
              if (item) push(item);
            }
            // Defaults are visible in the snapshot, not in the action list.
            for (const m of r.snapshot.members) {
              if (m.seat?.defaulted) push({ id: `walk-${m.wallet}`, tone: 'bad', text: `${m.wallet === wallet?.address ? 'You' : (m.name ?? 'A member')} stopped paying after the grace period. Their missed turns are covered from their own holdback, then their vouch, then the reserve.` });
            }
            if (r.snapshot.status === 'Closed') stop = true;
          } catch {
            // Devnet RPC hiccup: keep the last good picture and try again.
          } finally {
            ticking.current = false;
          }
        }
        await new Promise((res) => setTimeout(res, 3000));
      }
    };
    loop();
    return () => {
      stop = true;
    };
  }, [plan, describe, push, wallet]);

  useEffect(() => {
    if (!plan || !wallet || inbox) return;
    (async () => {
      try {
        const r = await fetch('/api/demo/inbox', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ circle: plan.circle, member: wallet.address }),
        }).then((x) => x.json());
        if (r.inbox) setInbox({ inbox: r.inbox, seat: await seatPda(plan.circle, wallet.address) });
      } catch {
        /* retry on next render */
      }
    })();
  }, [plan, wallet, inbox]);

  const relativePays = async () => {
    if (!plan || !wallet) return;
    setBusy('A relative is sending $200 into your seat’s inbox…');
    try {
      const r = await fetch('/api/demo/relative-pays', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ circle: plan.circle, member: wallet.address }),
      }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      push({ id: r.signature, sig: r.signature, tone: 'good', text: 'A relative sent your turn into your seat’s inbox with a plain transfer. The crank credits it on the next tick.' });
    } catch (e) {
      setError(friendly(e));
      setTimeout(() => setError(null), 7000);
    } finally {
      setBusy(null);
    }
  };

  const start = async () => {
    if (!wallet) return;
    setError(null);
    setFeed([]);
    seen.current.clear();
    setSnap(null);
    try {
      setBusy('Topping up your devnet wallet and seating four members…');
      const [, p] = await Promise.all([api.faucet(wallet.address), api.newDemo()]);
      setBusy('Sign to take the last seat…');
      const sig = await joinCircle(wallet, p.circle);
      push({ id: sig, sig, text: 'You took the last seat. Your wallet signed it in this browser.' });
      sessionStorage.setItem(PLAN_KEY, JSON.stringify(p));
      setPlan(p);
    } catch (e) {
      setError(friendly(e));
    } finally {
      setBusy(null);
    }
  };

  const pay = async () => {
    if (!wallet || !plan) return;
    setBusy('Paying your turn…');
    setError(null);
    try {
      const sig = await payTurn(wallet, plan.circle);
      push({ id: sig, sig, tone: 'good', text: 'You paid your turn. That is a notch in the making.' });
    } catch (e) {
      setError(friendly(e));
      setTimeout(() => setError(null), 7000);
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    sessionStorage.removeItem(PLAN_KEY);
    setPlan(null);
    setSnap(null);
    setFeed([]);
    seen.current.clear();
  };

  const me = useMemo(() => snap?.members.find((m) => m.wallet === wallet?.address), [snap, wallet]);
  const bit = snap ? 1 << snap.round : 0;
  const paidThisRound = me?.seat ? (me.seat.paidMask & bit) !== 0 : false;
  const coveredByHoldback = me?.seat && snap ? BigInt(me.seat.holdback) >= BigInt(snap.contribution) : false;
  const left = snap ? snap.roundDeadline - now : 0;
  const myTurn = snap && me ? snap.order.indexOf(me.wallet) : -1;

  return (
    <>
    <Nav cta={false} />
    <main className={styles.page}>

      <section className={styles.grid}>
        <div className={styles.stage}>
          {snap ? (
            <CircleRing snap={snap} you={wallet?.address} />
          ) : (
            <div className={styles.placeholder}>
              <h1>Run a savings circle.</h1>
              <p>
                Five seats, $200 a turn in test dollars, a new round every 25 seconds. Ada and Kofi have long records on devnet, Lucía has none, and
                Bo&apos;s seat is backed by $400 his friend Chidi vouched. You take the fifth seat with a wallet that lives in this browser: no install, no funds of
                your own, and every button is a real transaction.
              </p>
              <button className={styles.primary} onClick={start} disabled={!wallet || !!busy}>
                {busy ?? 'Take a seat'}
              </button>
            </div>
          )}
        </div>

        <aside className={styles.side}>
          {!snap && residents && (
            <div className={styles.card}>
              <div className={styles.cardHead}>
                <span>Who&apos;s at the table</span>
                <span className={styles.mono}>live records</span>
              </div>
              <ol className={styles.order}>
                {residents
                  .filter((r) => r.key !== 'chidi')
                  .map((r) => (
                    <li key={r.key}>
                      <span className={styles.mono}>·</span>
                      <span>
                        <Link href={`/notch/${r.wallet}`}>{r.name}</Link>
                      </span>
                      <span className={styles.mono}>
                        {r.key === 'bo' ? 'vouched $400 by Chidi' : r.notches === 0 ? 'no notches yet' : `${r.notches} notches · credit ${dollars(r.creditAvailable)}`}
                      </span>
                    </li>
                  ))}
                <li>
                  <span className={styles.mono}>·</span>
                  <span>Lucía</span>
                  <span className={styles.mono}>brand new · no notches</span>
                </li>
                <li className={styles.mine}>
                  <span className={styles.mono}>·</span>
                  <span>You</span>
                  <span className={styles.mono}>open seat</span>
                </li>
              </ol>
              <p className={styles.hint}>
                Order is set by trust when the circle starts: earned credit plus vouched cash, highest first. Bo will take the pot and stop paying — watch
                what covers him.
              </p>
            </div>
          )}
          {snap && me && (
            <div className={styles.card}>
              <div className={styles.cardHead}>
                <span>Your seat</span>
                <span className={styles.mono}>{snap.status === 'Active' ? `round ${snap.round + 1} of ${snap.size}` : snap.status.toLowerCase()}</span>
              </div>
              {snap.status === 'Forming' && <p className={styles.note}>Waiting for the circle to start. The order is set by trust, so as a newcomer you'll go late.</p>}
              {snap.status === 'Active' && (
                <>
                  <p className={styles.big}>{myTurn >= 0 ? `You take the pot in round ${myTurn + 1}` : 'Seated'}</p>
                  <p className={styles.note}>
                    {paidThisRound
                      ? 'Paid for this round.'
                      : coveredByHoldback
                        ? 'This round is paid automatically from the part of your pot that was held back.'
                        : left > 0
                          ? `Due in ${left}s.`
                          : left > -snap.graceSecs
                            ? `Late: ${snap.graceSecs + left}s of grace left.`
                            : 'Missed. It will be covered and written into your notch.'}
                  </p>
                  <button className={styles.primary} onClick={pay} disabled={!!busy || paidThisRound || coveredByHoldback || me.seat?.defaulted}>
                    {busy ?? (paidThisRound ? 'Paid' : `Pay my ${dollars(snap.contribution)} turn`)}
                  </button>
                  <p className={styles.hint}>Or let the timer run out and watch the circle cover your turn — and remember it.</p>
                  {inbox && !paidThisRound && !coveredByHoldback && !me.seat?.defaulted && (
                    <div className={styles.inbox}>
                      <p className={styles.inboxHead}>Someone else can pay it</p>
                      <p className={styles.hint}>
                        Your seat has an inbox. Any wallet, exchange or payment app can send dollars to it; the circle credits them as your turn —
                        you don&apos;t sign anything.
                      </p>
                      <a className={styles.inboxAddr} href={explorer.account(inbox.inbox)} target="_blank" rel="noreferrer">
                        {inbox.inbox}
                      </a>
                      <div className={styles.row}>
                        <button className={styles.secondary} onClick={relativePays} disabled={!!busy}>
                          A relative pays
                        </button>
                        {POLLAR_KEY && snap && (
                          <PollarPay
                            seat={inbox.seat}
                            inbox={inbox.inbox}
                            contribution={snap.contribution}
                            onSent={(sig) =>
                              push({ id: sig, sig, tone: 'good', text: 'Paid by email through Pollar into your seat’s inbox. The crank credits it on the next tick.' })
                            }
                            onError={(m) => {
                              setError(friendly(m));
                              setTimeout(() => setError(null), 9000);
                            }}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
              {me.seat && BigInt(me.seat.received) > 0n && (
                <dl className={styles.kv}>
                  <dt>Pot</dt>
                  <dd>{dollars(me.seat.pot)}</dd>
                  <dt>Up front</dt>
                  <dd>{dollars(me.seat.received)}</dd>
                  <dt>Held back</dt>
                  <dd>{dollars(me.seat.holdback)}</dd>
                </dl>
              )}
              {snap.status === 'Closed' && (
                <div className={styles.done}>
                  <p className={styles.big}>Your notch is written.</p>
                  <p className={styles.note}>
                    It lives in the Solana Attestation Service, signed by the program, and any app can read it. Run another circle with the same wallet and it
                    counts: your credit moves you earlier and more of the pot comes to you up front.
                  </p>
                  <div className={styles.row}>
                    <Link className={styles.primary} href={`/notch/${wallet?.address}`}>
                      See your notch
                    </Link>
                    <button className={styles.secondary} onClick={() => { reset(); setTimeout(start, 50); }}>
                      Run another circle
                    </button>
                  </div>
                  {me.seat?.notch && (
                    <a className={styles.link} href={explorer.account(me.seat.notch)} target="_blank" rel="noreferrer">
                      Attestation on Solana Explorer ↗
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {snap && (
            <div className={styles.card}>
              <div className={styles.cardHead}>
                <span>Payout order</span>
                <span className={styles.mono}>trust = credit + vouch</span>
              </div>
              <ol className={styles.order}>
                {(snap.order.length ? snap.order : snap.members.map((m) => m.wallet)).map((w, i) => {
                  const m = snap.members.find((x) => x.wallet === w)!;
                  return (
                    <li key={w} className={m.seat?.defaulted ? styles.bad : m.wallet === wallet?.address ? styles.mine : ''}>
                      <span className={styles.mono}>{i + 1}</span>
                      <span>{m.wallet === wallet?.address ? 'You' : (m.name ?? w.slice(0, 4))}</span>
                      <span className={styles.mono}>
                        {m.seat && BigInt(m.seat.received) > 0n
                          ? `${dollars(m.seat.received)} up front`
                          : BigInt(m.seat?.vouchIn ?? '0') > 0n
                            ? `vouched ${dollars(m.seat!.vouchIn)}`
                            : `credit ${dollars(m.creditAvailable)}`}
                      </span>
                    </li>
                  );
                })}
              </ol>
              <dl className={styles.kv}>
                <dt>Covered for walkers</dt>
                <dd>{dollars(snap.coveredTotal)}</dd>
                <dt>Short in a pot so far</dt>
                <dd>{dollars(snap.shortfallTotal)}</dd>
              </dl>
              {BigInt(snap.shortfallTotal) > 0n && (
                <p className={styles.hint}>
                  A member who walks before their own turn leaves pots short, and forfeits their own pot. That pot goes to the reserve and is shared back
                  to everyone who kept paying when the circle seals.
                </p>
              )}
            </div>
          )}

          {error && <p className={styles.error}>{error}</p>}

          {feed.length > 0 && (
            <div className={styles.card}>
              <div className={styles.cardHead}>
                <span>On chain</span>
                <a className={styles.mono} href={plan ? explorer.account(plan.circle) : '#'} target="_blank" rel="noreferrer">
                  circle ↗
                </a>
              </div>
              <ul className={styles.feed}>
                {feed.map((f) => (
                  <li key={f.id} data-tone={f.tone}>
                    <span>{f.text}</span>
                    {f.sig && (
                      <a href={explorer.tx(f.sig)} target="_blank" rel="noreferrer" className={styles.mono}>
                        tx ↗
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </section>
    </main>
    </>
  );
}
