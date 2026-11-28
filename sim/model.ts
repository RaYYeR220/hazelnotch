/**
 * The circle model.
 *
 * A savings circle: n members each put in c per round for n rounds, and each
 * round one member takes the pot. The failure we care about is the member who
 * takes the pot early and then stops paying, leaving the people still waiting
 * short. Three payout policies are run on the exact same circles:
 *
 *   naive       - the recipient gets the whole pot up front.
 *   collateral  - the recipient leaves every contribution they still owe in
 *                 escrow; the escrow pays those contributions for them.
 *   hazelnotch  - the recipient's earned credit line plus cash vouches decide
 *                 how much of what they still owe can stay unsecured; only the
 *                 rest is held back. A 1% fee on each pot funds a circle
 *                 reserve that backstops defaults.
 *
 * Money is USDC at $1, no interest, no time value. Every flow is tracked per
 * member so a close-of-circle conservation check can prove nothing leaks.
 */

import type { Rng } from "./prng.ts";

export type Policy = "naive" | "collateral" | "hazelnotch";
export const POLICIES: Policy[] = ["naive", "collateral", "hazelnotch"];

export type Population = "first" | "seasoned" | "mix";

/** Protocol constants of the Hazelnotch payout rule. */
export interface ProtocolParams {
  /** Fee on each paid-out pot, in basis points, sent to the circle reserve. */
  feeBps: number;
  /** Credit earned per USDC paid on time in past circles. */
  creditRatio: number;
  /** Hard cap on any member's credit line, in USDC. */
  creditCap: number;
  /** Each USDC a member failed to pay in the past removes this much credit. */
  defaultPenalty: number;
}

/** How members behave and how populations are drawn. */
export interface BehaviourParams {
  /** Share of members of the opportunistic type (the rest are reliable). */
  opportunisticShare: number;
  /** Seasoned members have Uniform{0..max} prior circles. */
  seasonedPriorMax: number;
  /** In the mix population, share of members with no prior circles. */
  mixNewcomerShare: number;
  /** In the mix population, chance a member with credit vouches for one member without credit. */
  vouchProb: number;
  /** Size of one vouch, in units of c. */
  vouchUnits: number;
}

/** One cell of the sweep. */
export interface CellParams {
  population: Population;
  n: number;
  c: number;
  /** Chance an opportunistic member walks right after payout when walking pays. */
  pWalk: number;
  /** Per-round chance of a hardship default, for every member. */
  pShock: number;
  /** How much a member values keeping their credit line: future_credit_value = kappa * L. */
  kappa: number;
  /**
   * When true, an opportunistic member's past circles also show a walk with
   * probability pWalk, so history carries a signal about type. Off by default:
   * the headline assumes history says nothing about who is opportunistic.
   */
  historySignal: boolean;
}

export const NEVER = 1 << 30;
export const MAX_PRIOR = 3;
const EPS = 1e-9;

/** A circle as drawn, before any policy is applied. Shared by all three policies. */
export interface Circle {
  n: number;
  c: number;
  opportunistic: Uint8Array;
  priorCircles: Uint8Array;
  pastDefaults: Uint8Array;
  /** Earned credit line from history (USDC). */
  L: Float64Array;
  /** Cash vouched for this member by another member (USDC). */
  V: Float64Array;
  /** Who posted the vouch, -1 if none. */
  voucher: Int32Array;
  /** First round in which hardship stops this member paying; NEVER if none. */
  shockRound: Int32Array;
  /** Pre-drawn coin for the walk decision (walk when walkU < pWalk and walking pays). */
  walkU: Float64Array;
}

/** Credit line from history: min(cap, ratio * paid on time) - penalty * defaulted, floored at 0. */
export function creditLine(paidOnTime: number, defaulted: number, proto: ProtocolParams): number {
  return Math.max(
    0,
    Math.min(proto.creditCap, proto.creditRatio * paidOnTime) - proto.defaultPenalty * defaulted,
  );
}

/** First round of a hardship default: geometric on {0, 1, 2, ...} with per-round rate pShock. */
export function drawShockRound(rng: Rng, pShock: number): number {
  const u = rng();
  if (pShock <= 0) return NEVER;
  const r = Math.floor(Math.log(1 - u) / Math.log(1 - pShock));
  return r > 1e6 ? NEVER : r;
}

export function emptyCircle(n: number, c: number): Circle {
  return {
    n,
    c,
    opportunistic: new Uint8Array(n),
    priorCircles: new Uint8Array(n),
    pastDefaults: new Uint8Array(n),
    L: new Float64Array(n),
    V: new Float64Array(n),
    voucher: new Int32Array(n).fill(-1),
    shockRound: new Int32Array(n).fill(NEVER),
    walkU: new Float64Array(n).fill(1),
  };
}

/**
 * Draw one member's past: up to MAX_PRIOR circles of the same size and
 * contribution. In each, the member may have defaulted (hardship over n
 * rounds, plus a past walk if the history signal is on). A default at round d
 * means d contributions paid on time and (n - d) * c missed.
 * Uniforms are always drawn for all MAX_PRIOR slots so streams stay aligned.
 */
function drawHistory(
  rng: Rng,
  cell: CellParams,
  opportunistic: boolean,
  prior: number,
  proto: ProtocolParams,
): { L: number; defaults: number } {
  const { n, c } = cell;
  const pHardship = 1 - Math.pow(1 - cell.pShock, n);
  const pDefault =
    opportunistic && cell.historySignal ? 1 - (1 - pHardship) * (1 - cell.pWalk) : pHardship;
  let paid = 0;
  let missed = 0;
  let defaults = 0;
  for (let j = 0; j < MAX_PRIOR; j++) {
    const u1 = rng();
    const u2 = rng();
    if (j >= prior) continue;
    if (u1 < pDefault) {
      const d = Math.floor(u2 * n);
      paid += d * c;
      missed += (n - d) * c;
      defaults++;
    } else {
      paid += n * c;
    }
  }
  return { L: creditLine(paid, missed, proto), defaults };
}

/** Draw a whole circle for a cell. */
export function drawCircle(
  rng: Rng,
  cell: CellParams,
  beh: BehaviourParams,
  proto: ProtocolParams,
): Circle {
  const { n, c } = cell;
  const cir = emptyCircle(n, c);
  for (let m = 0; m < n; m++) {
    const uType = rng();
    const uPrior = rng();
    const uNew = rng();
    const opp = uType < beh.opportunisticShare;
    cir.opportunistic[m] = opp ? 1 : 0;
    let prior = 0;
    if (cell.population === "seasoned") {
      prior = Math.floor(uPrior * (beh.seasonedPriorMax + 1));
    } else if (cell.population === "mix") {
      prior = uNew < beh.mixNewcomerShare ? 0 : 1 + Math.floor(uPrior * beh.seasonedPriorMax);
    }
    cir.priorCircles[m] = prior;
    const h = drawHistory(rng, cell, opp, prior, proto);
    cir.L[m] = h.L;
    cir.pastDefaults[m] = h.defaults;
    cir.shockRound[m] = drawShockRound(rng, cell.pShock);
    cir.walkU[m] = rng();
  }
  if (cell.population === "mix") {
    // Members with credit may put cash behind members without it. Vouchers
    // cannot see type: a vouch is as likely to back an opportunist as not.
    for (let v = 0; v < n; v++) {
      if (cir.L[v] <= 0) continue;
      if (rng() >= beh.vouchProb) continue;
      let count = 0;
      for (let m = 0; m < n; m++) if (m !== v && cir.L[m] === 0 && cir.voucher[m] < 0) count++;
      if (count === 0) continue;
      let pick = Math.floor(rng() * count);
      for (let m = 0; m < n; m++) {
        if (m !== v && cir.L[m] === 0 && cir.voucher[m] < 0) {
          if (pick === 0) {
            cir.V[m] = beh.vouchUnits * c;
            cir.voucher[m] = v;
            break;
          }
          pick--;
        }
      }
    }
  }
  return cir;
}

/** What one policy did to one circle. Reused between runs to keep the sweep allocation-free. */
export interface Outcome {
  /** Members who never stopped paying. */
  honest: number;
  /** Sum over honest members of max(0, -net), after the close-of-circle settlement. */
  honestLoss: number;
  /** Upfront / pot for the round-0 recipient (NaN if that slot was cancelled). */
  share0: number;
  /** Upfront / pot for the round-floor(n/2) recipient (NaN if cancelled). */
  shareMid: number;
  fees: number;
  reserveDrawn: number;
  /** Part of reserveDrawn spent on members who stopped before their own payout. */
  reserveDrawnBeforePayout: number;
  vouchPosted: number;
  vouchDrawn: number;
  /** Missing contributions not covered by holdback, vouch or reserve (before settlement). */
  uncovered: number;
  /** Part of uncovered owed by members who had already taken their payout: the credit loss. */
  uncoveredAfterPayout: number;
  /** What members who left before their turn did not get back at par, after settlement. */
  leftEarlyLoss: number;
  walks: number;
  shocksBeforePayout: number;
  shocksAfterPayout: number;
  cancelledSlots: number;
  /** Money still held when nobody honest is left to receive it. */
  unallocated: number;
  /** |sum of all member nets + unallocated|; must be ~0. */
  conservationError: number;
  /** Escrow could not cover a scheduled auto-pay (must stay 0). */
  integrityError: number;
}

export function newOutcome(): Outcome {
  return {
    honest: 0,
    honestLoss: 0,
    share0: NaN,
    shareMid: NaN,
    fees: 0,
    reserveDrawn: 0,
    reserveDrawnBeforePayout: 0,
    vouchPosted: 0,
    vouchDrawn: 0,
    uncovered: 0,
    uncoveredAfterPayout: 0,
    leftEarlyLoss: 0,
    walks: 0,
    shocksBeforePayout: 0,
    shocksAfterPayout: 0,
    cancelledSlots: 0,
    unallocated: 0,
    conservationError: 0,
    integrityError: 0,
  };
}

function resetOutcome(o: Outcome): void {
  o.honest = 0;
  o.honestLoss = 0;
  o.share0 = NaN;
  o.shareMid = NaN;
  o.fees = 0;
  o.reserveDrawn = 0;
  o.reserveDrawnBeforePayout = 0;
  o.vouchPosted = 0;
  o.vouchDrawn = 0;
  o.uncovered = 0;
  o.uncoveredAfterPayout = 0;
  o.leftEarlyLoss = 0;
  o.walks = 0;
  o.shocksBeforePayout = 0;
  o.shocksAfterPayout = 0;
  o.cancelledSlots = 0;
  o.unallocated = 0;
  o.conservationError = 0;
  o.integrityError = 0;
}

/** Per-member trace, filled only when asked for (self-checks, credit journey). */
export interface MemberTrace {
  slot: number;
  pot: number;
  upfront: number;
  holdback: number;
  received: boolean;
  /** Round from which the member stopped paying; NEVER if they completed. */
  stoppedAt: number;
  walked: boolean;
  net: number;
}

/** Preallocated buffers, one set per circle size. */
class Scratch {
  order: Int32Array;
  active: Uint8Array;
  received: Uint8Array;
  leftEarly: Uint8Array;
  stoppedAt: Int32Array;
  walked: Uint8Array;
  slot: Int32Array;
  potAt: Float64Array;
  upfrontAt: Float64Array;
  holdAt: Float64Array;
  holdRem: Float64Array;
  dueRem: Float64Array;
  vouchRem: Float64Array;
  paid: Float64Array;
  cashIn: Float64Array;
  cashOut: Float64Array;
  constructor(n: number) {
    this.order = new Int32Array(n);
    this.active = new Uint8Array(n);
    this.received = new Uint8Array(n);
    this.leftEarly = new Uint8Array(n);
    this.stoppedAt = new Int32Array(n);
    this.walked = new Uint8Array(n);
    this.slot = new Int32Array(n);
    this.potAt = new Float64Array(n);
    this.upfrontAt = new Float64Array(n);
    this.holdAt = new Float64Array(n);
    this.holdRem = new Float64Array(n);
    this.dueRem = new Float64Array(n);
    this.vouchRem = new Float64Array(n);
    this.paid = new Float64Array(n);
    this.cashIn = new Float64Array(n);
    this.cashOut = new Float64Array(n);
  }
}
const scratchBySize = new Map<number, Scratch>();
function scratchFor(n: number): Scratch {
  let s = scratchBySize.get(n);
  if (!s) {
    s = new Scratch(n);
    scratchBySize.set(n, s);
  }
  return s;
}

/**
 * Payout order. Naive and full collateral pay in join order (which is random
 * with respect to type and history). Hazelnotch pays the most trusted first:
 * (L + V) descending, ties by join order.
 */
function fillOrder(policy: Policy, cir: Circle, order: Int32Array): void {
  const n = cir.n;
  for (let i = 0; i < n; i++) order[i] = i;
  if (policy !== "hazelnotch") return;
  // insertion sort, n <= 12
  for (let i = 1; i < n; i++) {
    const x = order[i];
    const kx = cir.L[x] + cir.V[x];
    let j = i - 1;
    while (j >= 0) {
      const y = order[j];
      const ky = cir.L[y] + cir.V[y];
      if (ky > kx || (ky === kx && y < x)) break;
      order[j + 1] = y;
      j--;
    }
    order[j + 1] = x;
  }
}

/**
 * Run one circle under one policy.
 *
 * Round r, in order:
 *   1. Hardship: any paying member whose shock round is r stops paying for good.
 *   2. Contributions. A paying member who has not yet received pays c from
 *      their wallet. A paying member who has received pays from their wallet
 *      until their unsecured obligation is met; their holdback escrow then
 *      auto-pays the remaining rounds. For a member who has stopped paying,
 *      each missing c is covered by their remaining holdback, then cash vouched
 *      for them, then the circle reserve; whatever is left is a shortfall and
 *      the pot is simply smaller.
 *   3. Payout to the scheduled recipient. If they stopped paying before their
 *      turn, the slot is cancelled and the pot is held by the circle until
 *      close. Otherwise the policy sets fee and holdback, and the recipient
 *      gets the rest up front.
 *   4. An opportunistic recipient walks (stops paying from round r + 1) when
 *      their pre-drawn coin says so and walking pays:
 *        upfront - contributions_paid_so_far > future_credit_value,
 *      where future_credit_value = kappa * L under Hazelnotch and 0 otherwise.
 *
 * Close: unused holdback returns to its owner, unused vouch cash to its
 * voucher. Everything the circle still holds (cancelled-slot pots plus the
 * reserve) is settled: first making honest members whole, then refunding
 * members who left before their turn at par from the cancelled-slot pots, then
 * returning the rest to honest members in equal shares.
 */
export function runCircle(
  policy: Policy,
  cir: Circle,
  cell: CellParams,
  proto: ProtocolParams,
  o: Outcome,
  onHonestMemberLoss?: (lossPer100: number) => void,
  trace?: MemberTrace[],
): void {
  const { n, c } = cir;
  const hz = policy === "hazelnotch";
  const s = scratchFor(n);
  resetOutcome(o);
  fillOrder(policy, cir, s.order);
  s.active.fill(1);
  s.received.fill(0);
  s.leftEarly.fill(0);
  s.stoppedAt.fill(NEVER);
  s.walked.fill(0);
  s.slot.fill(-1);
  s.potAt.fill(0);
  s.upfrontAt.fill(0);
  s.holdAt.fill(0);
  s.holdRem.fill(0);
  s.dueRem.fill(0);
  s.vouchRem.fill(0);
  s.paid.fill(0);
  s.cashIn.fill(0);
  s.cashOut.fill(0);
  for (let r = 0; r < n; r++) s.slot[s.order[r]] = r;

  let reserve = 0;
  let pool = 0;
  const mid = Math.floor(n / 2);

  // Vouches are a Hazelnotch instrument: cash goes into escrow at open.
  if (hz) {
    for (let m = 0; m < n; m++) {
      const v = cir.V[m];
      if (v > 0) {
        s.vouchRem[m] = v;
        s.cashOut[cir.voucher[m]] += v;
        o.vouchPosted += v;
      }
    }
  }

  for (let r = 0; r < n; r++) {
    // 1. hardship
    for (let m = 0; m < n; m++) {
      if (s.active[m] && cir.shockRound[m] === r) {
        s.active[m] = 0;
        s.stoppedAt[m] = r;
        if (s.received[m]) o.shocksAfterPayout++;
        else {
          o.shocksBeforePayout++;
          s.leftEarly[m] = 1;
        }
      }
    }

    // 2. contributions
    let pot = 0;
    for (let m = 0; m < n; m++) {
      if (s.active[m]) {
        if (!s.received[m]) {
          s.cashOut[m] += c;
          s.paid[m] += c;
          pot += c;
        } else {
          const w = Math.min(c, s.dueRem[m]);
          s.dueRem[m] -= w;
          s.cashOut[m] += w;
          s.paid[m] += w;
          const want = c - w;
          const e = Math.min(want, s.holdRem[m]);
          s.holdRem[m] -= e;
          if (want - e > EPS) o.integrityError += want - e;
          pot += w + e;
        }
      } else {
        let need = c;
        const h = Math.min(need, s.holdRem[m]);
        s.holdRem[m] -= h;
        need -= h;
        const v = Math.min(need, s.vouchRem[m]);
        s.vouchRem[m] -= v;
        need -= v;
        o.vouchDrawn += v;
        const z = Math.min(need, reserve);
        reserve -= z;
        need -= z;
        o.reserveDrawn += z;
        if (!s.received[m]) o.reserveDrawnBeforePayout += z;
        o.uncovered += need;
        if (s.received[m]) o.uncoveredAfterPayout += need;
        pot += c - need;
      }
    }

    // 3. payout
    const rec = s.order[r];
    if (!s.active[rec]) {
      pool += pot;
      o.cancelledSlots++;
      continue;
    }
    const R = (n - 1 - r) * c;
    let fee = 0;
    let hold = 0;
    if (policy === "collateral") {
      hold = Math.min(R, pot);
    } else if (hz) {
      fee = (pot * proto.feeBps) / 10_000;
      reserve += fee;
      o.fees += fee;
      const unsecured = Math.min(R, cir.L[rec] + cir.V[rec]);
      hold = Math.min(R - unsecured, pot - fee);
    }
    const upfront = pot - fee - hold;
    s.cashIn[rec] += upfront;
    s.received[rec] = 1;
    s.holdRem[rec] = hold;
    s.dueRem[rec] = R - hold;
    s.potAt[rec] = pot;
    s.upfrontAt[rec] = upfront;
    s.holdAt[rec] = hold;
    if (r === 0) o.share0 = pot > 0 ? upfront / pot : NaN;
    if (r === mid) o.shareMid = pot > 0 ? upfront / pot : NaN;

    // 4. the walk decision
    if (cir.opportunistic[rec] && r < n - 1 && cir.walkU[rec] < cell.pWalk) {
      const gain = upfront - s.paid[rec];
      const keep = hz ? cell.kappa * cir.L[rec] : 0;
      if (gain > keep + EPS) {
        s.active[rec] = 0;
        s.stoppedAt[rec] = r + 1;
        s.walked[rec] = 1;
        o.walks++;
      }
    }
  }

  // Close: unused escrow goes home.
  for (let m = 0; m < n; m++) {
    if (s.holdRem[m] > 0) {
      s.cashIn[m] += s.holdRem[m];
      s.holdRem[m] = 0;
    }
    if (s.vouchRem[m] > 0) {
      s.cashIn[cir.voucher[m]] += s.vouchRem[m];
      s.vouchRem[m] = 0;
    }
  }

  // Settlement, step 1: make honest members whole (cancelled pots first, then reserve).
  let honest = 0;
  let need = 0;
  for (let m = 0; m < n; m++) {
    if (!s.active[m]) continue;
    honest++;
    const net = s.cashIn[m] - s.cashOut[m];
    if (net < 0) need -= net;
  }
  if (need > EPS && pool + reserve > EPS) {
    const pay = Math.min(need, pool + reserve);
    const frac = pay / need;
    for (let m = 0; m < n; m++) {
      if (!s.active[m]) continue;
      const net = s.cashIn[m] - s.cashOut[m];
      if (net < 0) s.cashIn[m] += -net * frac;
    }
    const fromPool = Math.min(pay, pool);
    pool -= fromPool;
    reserve -= pay - fromPool;
  }

  // Step 2: members who left before their turn get back what they paid, at par,
  // out of the cancelled-slot pots only.
  let refundNeed = 0;
  for (let m = 0; m < n; m++) if (s.leftEarly[m]) refundNeed += s.paid[m];
  if (refundNeed > EPS && pool > EPS) {
    const pay = Math.min(refundNeed, pool);
    const frac = pay / refundNeed;
    for (let m = 0; m < n; m++) if (s.leftEarly[m]) s.cashIn[m] += s.paid[m] * frac;
    pool -= pay;
  }

  // Step 3: what is left goes back to honest members in equal shares.
  const left = pool + reserve;
  if (honest > 0) {
    const each = left / honest;
    for (let m = 0; m < n; m++) if (s.active[m]) s.cashIn[m] += each;
  } else {
    o.unallocated = left;
  }

  // Outcome
  let sumNet = 0;
  let honestLoss = 0;
  const base = n * c;
  for (let m = 0; m < n; m++) {
    const net = s.cashIn[m] - s.cashOut[m];
    sumNet += net;
    if (s.active[m]) {
      const loss = net < -0.005 ? -net : 0;
      honestLoss += loss;
      if (onHonestMemberLoss) onHonestMemberLoss((100 * loss) / base);
    } else if (s.leftEarly[m] && net < -0.005) {
      o.leftEarlyLoss += -net;
    }
    if (trace) {
      trace[m] = {
        slot: s.slot[m],
        pot: s.potAt[m],
        upfront: s.upfrontAt[m],
        holdback: s.holdAt[m],
        received: s.received[m] === 1,
        stoppedAt: s.stoppedAt[m],
        walked: s.walked[m] === 1,
        net,
      };
    }
  }
  o.honest = honest;
  o.honestLoss = honestLoss;
  o.conservationError = Math.abs(sumNet + o.unallocated);
}
