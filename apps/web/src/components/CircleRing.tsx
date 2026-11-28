'use client';

import type { MemberView, Snapshot } from '@/lib/client';
import { dollars } from '@/lib/client';
import styles from './CircleRing.module.css';

const R = 150;
const CX = 220;
const CY = 220;

function seatPos(i: number, n: number, r = R) {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
  return { x: CX + r * Math.cos(a), y: CY + r * Math.sin(a), a };
}

/**
 * One circle, live from chain: seats in payout order, this round's
 * contributions flowing in, and each payout split into what the recipient
 * took home and what was held back to pay their remaining turns.
 */
export function CircleRing({ snap, you }: { snap: Snapshot; you?: string }) {
  const n = snap.size;
  const bit = 1 << snap.round;
  const byWallet = new Map(snap.members.map((m) => [m.wallet, m]));
  const ordered: (MemberView | undefined)[] =
    snap.order.length === n ? snap.order.map((w) => byWallet.get(w)) : snap.members.concat(Array(n - snap.members.length).fill(undefined));
  const contribution = Number(BigInt(snap.contribution)) / 1e6;
  const collected = Number(BigInt(snap.roundCollected)) / 1e6;
  const potSize = contribution * n;

  return (
    <svg className={styles.ring} viewBox="0 0 440 440" role="img" aria-label={`Circle, round ${snap.round + 1} of ${n}`}>
      <circle cx={CX} cy={CY} r={R} className={styles.track} />
      {ordered.map((m, i) => {
        const p = seatPos(i, n);
        const isTaker = snap.status === 'Active' && i === snap.round;
        const paid = m?.seat ? (m.seat.paidMask & bit) !== 0 : false;
        const covered = m?.seat ? BigInt(m.seat.holdback) >= BigInt(snap.contribution) : false;
        return (
          <g key={i}>
            {snap.status === 'Active' && m && (paid || covered) && (
              <line x1={p.x} y1={p.y} x2={CX} y2={CY} className={covered && !paid ? styles.spokeHeld : styles.spoke} />
            )}
            {isTaker && <line x1={CX} y1={CY} x2={p.x} y2={p.y} className={styles.payout} />}
          </g>
        );
      })}
      {ordered.map((m, i) => {
        const p = seatPos(i, n);
        const label = seatPos(i, n, R + 40);
        const anchor = Math.abs(label.x - CX) < 30 ? 'middle' : label.x > CX ? 'start' : 'end';
        const lx = anchor === 'middle' ? label.x : label.x + (anchor === 'start' ? -6 : 6);
        const ly = anchor === 'middle' ? (label.y < CY ? label.y - 8 : label.y + 10) : label.y;
        const seat = m?.seat;
        const received = seat ? Number(BigInt(seat.received)) / 1e6 : 0;
        const pot = seat ? Number(BigInt(seat.pot)) / 1e6 : 0;
        const share = pot > 0 ? received / pot : 0;
        const tookPot = seat && (seat.status === 'Received' || (seat.status === 'Sealed' && pot > 0) || (seat.defaulted && pot > 0));
        const arc = 2 * Math.PI * 24;
        const cls = [
          styles.seat,
          seat?.defaulted ? styles.defaulted : '',
          m?.wallet === you ? styles.you : '',
          snap.status === 'Active' && i === snap.round ? styles.taker : '',
          !m ? styles.empty : '',
        ].join(' ');
        return (
          <g key={`s${i}`} className={cls}>
            <circle cx={p.x} cy={p.y} r={24} className={styles.seatBg} />
            {tookPot && (
              <>
                <circle cx={p.x} cy={p.y} r={24} className={styles.held} strokeDasharray={`${arc} ${arc}`} transform={`rotate(-90 ${p.x} ${p.y})`} />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={24}
                  className={styles.up}
                  strokeDasharray={`${arc * share} ${arc}`}
                  transform={`rotate(-90 ${p.x} ${p.y})`}
                />
              </>
            )}
            <text x={p.x} y={p.y + 5} className={styles.turn}>
              {i + 1}
            </text>
            <text x={lx} y={ly - 4} className={styles.name} textAnchor={anchor}>
              {m ? (m.wallet === you ? 'You' : (m.name ?? m.wallet.slice(0, 4))) : 'open seat'}
            </text>
            <text x={lx} y={ly + 12} className={styles.sub} textAnchor={anchor}>
              {seat?.defaulted ? 'walked' : tookPot ? `${dollars(seat!.received)} up front` : m ? `credit ${dollars(m.creditAvailable)}` : ''}
            </text>
          </g>
        );
      })}
      <g className={styles.pot}>
        <circle cx={CX} cy={CY} r={58} className={styles.potBg} />
        <circle
          cx={CX}
          cy={CY}
          r={58}
          className={styles.potFill}
          strokeDasharray={`${2 * Math.PI * 58 * Math.min(1, collected / potSize)} ${2 * Math.PI * 58}`}
          transform={`rotate(-90 ${CX} ${CY})`}
        />
        <text x={CX} y={CY - 2} className={styles.potAmount}>
          {snap.status === 'Active' ? `$${collected.toFixed(0)}` : snap.status === 'Forming' ? `${snap.joined}/${n}` : 'sealed'}
        </text>
        <text x={CX} y={CY + 20} className={styles.potLabel}>
          {snap.status === 'Active' ? `pot · round ${snap.round + 1}/${n}` : snap.status === 'Forming' ? 'seats taken' : 'every seat notched'}
        </text>
      </g>
    </svg>
  );
}
