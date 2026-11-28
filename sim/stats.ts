/**
 * Per-cell, per-policy aggregation of circle outcomes.
 */

import type { Outcome } from "./model.ts";

/** Nearest-rank quantile of an ascending-sorted array. */
export function quantileSorted(xs: ArrayLike<number>, q: number): number {
  if (xs.length === 0) return NaN;
  const idx = Math.min(xs.length - 1, Math.max(0, Math.ceil(q * xs.length) - 1));
  return xs[idx];
}

export interface PolicySummary {
  circles: number;
  circlesWithNoHonestMember: number;
  /** Honest members' loss per $100 of their scheduled contributions, one value per circle. */
  honestLossPer100: { mean: number; ci95: number; p50: number; p95: number; p99: number; max: number };
  /** Same, one value per honest member (tail of what an individual can lose). */
  honestMemberLossPer100: { mean: number; p95: number; p99: number; shareWithAnyLoss: number };
  /** Share of circles where at least one honest member ended below zero. */
  shareCirclesAnyHonestLoss: number;
  upfrontShare: {
    round0: number;
    roundMid: number;
    roundMidIndex: number;
    round0Cancelled: number;
    roundMidCancelled: number;
  };
  reserve: {
    feesPerCircle: number;
    drawnPerCircle: number;
    /** Share of all reserve draws that went to members who stopped before their own payout. */
    shareOfDrawsBeforePayout: number;
    /** Sum drawn / sum of fees collected. */
    utilisation: number;
    /** Mean over circles of drawn / fees. */
    meanCircleUtilisation: number;
    shareCirclesTapped: number;
  };
  /**
   * Missing contributions nothing covered in-flight (before close settlement).
   * "afterPayout" counts only members who had already taken their payout: that is
   * the credit loss. Misses by members who left before their turn are largely
   * repaid at close from their cancelled slot's pot.
   */
  uncovered: { perCircle: number; shareCircles: number; afterPayoutPerCircle: number; afterPayoutShareCircles: number };
  /** Members who left before their turn (hardship): what they did not get back at par. */
  leftEarly: { lossPerCircle: number; shareCirclesWithLoss: number };
  vouch: { postedPerCircle: number; drawnPerCircle: number };
  perCircle: {
    walks: number;
    hardshipBeforePayout: number;
    hardshipAfterPayout: number;
    cancelledSlots: number;
  };
  checks: { maxConservationError: number; integrityErrors: number };
}

export class PolicyAgg {
  readonly lossPer100: Float64Array;
  private k = 0;
  private memberLoss: number[] = [];
  private noHonest = 0;
  private anyLoss = 0;
  private s0 = 0;
  private n0 = 0;
  private sMid = 0;
  private nMid = 0;
  private fees = 0;
  private drawn = 0;
  private utilSum = 0;
  private utilN = 0;
  private tapped = 0;
  private uncovered = 0;
  private uncoveredCircles = 0;
  private uncoveredAfter = 0;
  private uncoveredAfterCircles = 0;
  private drawnBefore = 0;
  private leftEarlyLoss = 0;
  private leftEarlyCircles = 0;
  private vouchPosted = 0;
  private vouchDrawn = 0;
  private walks = 0;
  private shockPre = 0;
  private shockPost = 0;
  private cancelled = 0;
  private maxCons = 0;
  private integrity = 0;
  private total = 0;
  readonly pushMemberLoss = (x: number) => {
    this.memberLoss.push(x);
  };

  constructor(
    capacity: number,
    private readonly n: number,
    private readonly c: number,
  ) {
    this.lossPer100 = new Float64Array(capacity);
  }

  add(o: Outcome): void {
    this.total++;
    if (o.honest > 0) {
      this.lossPer100[this.k++] = (100 * o.honestLoss) / (o.honest * this.n * this.c);
      if (o.honestLoss > 0) this.anyLoss++;
    } else {
      // keep circles aligned across policies; NaN marks "nobody honest left"
      this.lossPer100[this.k++] = NaN;
      this.noHonest++;
    }
    if (!Number.isNaN(o.share0)) {
      this.s0 += o.share0;
      this.n0++;
    }
    if (!Number.isNaN(o.shareMid)) {
      this.sMid += o.shareMid;
      this.nMid++;
    }
    this.fees += o.fees;
    this.drawn += o.reserveDrawn;
    if (o.fees > 0) {
      this.utilSum += o.reserveDrawn / o.fees;
      this.utilN++;
    }
    if (o.reserveDrawn > 0) this.tapped++;
    this.uncovered += o.uncovered;
    if (o.uncovered > 1e-9) this.uncoveredCircles++;
    this.uncoveredAfter += o.uncoveredAfterPayout;
    if (o.uncoveredAfterPayout > 1e-9) this.uncoveredAfterCircles++;
    this.drawnBefore += o.reserveDrawnBeforePayout;
    this.leftEarlyLoss += o.leftEarlyLoss;
    if (o.leftEarlyLoss > 0) this.leftEarlyCircles++;
    this.vouchPosted += o.vouchPosted;
    this.vouchDrawn += o.vouchDrawn;
    this.walks += o.walks;
    this.shockPre += o.shocksBeforePayout;
    this.shockPost += o.shocksAfterPayout;
    this.cancelled += o.cancelledSlots;
    if (o.conservationError > this.maxCons) this.maxCons = o.conservationError;
    this.integrity += o.integrityError > 1e-9 ? 1 : 0;
  }

  /** Per-circle losses in circle order (aligned across policies; NaN = no honest member left). */
  lossValues(): Float64Array {
    return this.lossPer100.subarray(0, this.k);
  }

  summary(): PolicySummary {
    const N = this.total;
    const xs = this.lossValues().filter((x) => !Number.isNaN(x));
    let mean = 0;
    for (let i = 0; i < xs.length; i++) mean += xs[i];
    mean /= xs.length || 1;
    let ss = 0;
    for (let i = 0; i < xs.length; i++) ss += (xs[i] - mean) ** 2;
    const sd = xs.length > 1 ? Math.sqrt(ss / (xs.length - 1)) : 0;
    const sorted = Float64Array.from(xs).sort();
    const ml = Float64Array.from(this.memberLoss).sort();
    let mlMean = 0;
    let mlAny = 0;
    for (let i = 0; i < ml.length; i++) {
      mlMean += ml[i];
      if (ml[i] > 0) mlAny++;
    }
    mlMean /= ml.length || 1;
    return {
      circles: N,
      circlesWithNoHonestMember: this.noHonest,
      honestLossPer100: {
        mean,
        ci95: (1.96 * sd) / Math.sqrt(xs.length || 1),
        p50: quantileSorted(sorted, 0.5),
        p95: quantileSorted(sorted, 0.95),
        p99: quantileSorted(sorted, 0.99),
        max: sorted.length ? sorted[sorted.length - 1] : NaN,
      },
      honestMemberLossPer100: {
        mean: mlMean,
        p95: quantileSorted(ml, 0.95),
        p99: quantileSorted(ml, 0.99),
        shareWithAnyLoss: ml.length ? mlAny / ml.length : NaN,
      },
      shareCirclesAnyHonestLoss: this.anyLoss / (xs.length || 1),
      upfrontShare: {
        round0: this.s0 / (this.n0 || 1),
        roundMid: this.sMid / (this.nMid || 1),
        roundMidIndex: Math.floor(this.n / 2),
        round0Cancelled: N - this.n0,
        roundMidCancelled: N - this.nMid,
      },
      reserve: {
        feesPerCircle: this.fees / N,
        drawnPerCircle: this.drawn / N,
        shareOfDrawsBeforePayout: this.drawn > 0 ? this.drawnBefore / this.drawn : 0,
        utilisation: this.fees > 0 ? this.drawn / this.fees : 0,
        meanCircleUtilisation: this.utilN ? this.utilSum / this.utilN : 0,
        shareCirclesTapped: this.tapped / N,
      },
      uncovered: {
        perCircle: this.uncovered / N,
        shareCircles: this.uncoveredCircles / N,
        afterPayoutPerCircle: this.uncoveredAfter / N,
        afterPayoutShareCircles: this.uncoveredAfterCircles / N,
      },
      leftEarly: { lossPerCircle: this.leftEarlyLoss / N, shareCirclesWithLoss: this.leftEarlyCircles / N },
      vouch: { postedPerCircle: this.vouchPosted / N, drawnPerCircle: this.vouchDrawn / N },
      perCircle: {
        walks: this.walks / N,
        hardshipBeforePayout: this.shockPre / N,
        hardshipAfterPayout: this.shockPost / N,
        cancelledSlots: this.cancelled / N,
      },
      checks: { maxConservationError: this.maxCons, integrityErrors: this.integrity },
    };
  }
}

/**
 * Paired difference a - b of per-circle losses (same circles under two
 * policies). Returns mean and 95% half-width.
 */
export function pairedDiff(a: Float64Array, b: Float64Array): { mean: number; ci95: number } {
  const len = Math.min(a.length, b.length);
  let n = 0;
  let mean = 0;
  for (let i = 0; i < len; i++) {
    if (Number.isNaN(a[i]) || Number.isNaN(b[i])) continue;
    mean += a[i] - b[i];
    n++;
  }
  if (n === 0) return { mean: NaN, ci95: NaN };
  mean /= n;
  let ss = 0;
  for (let i = 0; i < len; i++) {
    if (Number.isNaN(a[i]) || Number.isNaN(b[i])) continue;
    ss += (a[i] - b[i] - mean) ** 2;
  }
  const sd = n > 1 ? Math.sqrt(ss / (n - 1)) : 0;
  return { mean, ci95: (1.96 * sd) / Math.sqrt(n) };
}
