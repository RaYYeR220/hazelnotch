// The payout arithmetic, mirrored from programs/hazelnotch/src/math.rs so the
// UI can show exactly what the program will do before anyone signs.

export const BPS = 10_000n;

export type ConfigNumbers = {
  feeBps: number;
  creditRatioBps: number;
  defaultPenaltyBps: number;
  creditCap: bigint;
};

export function creditLine(paidOnTime: bigint, defaultedAmount: bigint, cfg: ConfigNumbers): bigint {
  let earned = (paidOnTime * BigInt(cfg.creditRatioBps)) / BPS;
  if (earned > cfg.creditCap) earned = cfg.creditCap;
  const penalty = (defaultedAmount * BigInt(cfg.defaultPenaltyBps)) / BPS;
  return earned > penalty ? earned - penalty : 0n;
}

export function availableCredit(line: bigint, inUse: bigint): bigint {
  return line > inUse ? line - inUse : 0n;
}

export type Payout = {
  remainingObligation: bigint;
  fromCredit: bigint;
  fromVouch: bigint;
  holdback: bigint;
  fee: bigint;
  upfront: bigint;
};

const min = (a: bigint, b: bigint) => (a < b ? a : b);

export function splitPot(args: {
  pot: bigint;
  size: number;
  round: number;
  contribution: bigint;
  availableCredit: bigint;
  vouchFree: bigint;
  feeBps: number;
}): Payout {
  const turnsLeft = BigInt(args.size - 1 - args.round);
  if (turnsLeft < 0n) throw new Error('round past the end of the circle');
  const remainingObligation = turnsLeft * args.contribution;
  const fee = (args.pot * BigInt(args.feeBps)) / BPS;
  const fromCredit = min(remainingObligation, args.availableCredit);
  const fromVouch = min(remainingObligation - fromCredit, args.vouchFree);
  const afterFee = args.pot - fee;
  const holdback = min(remainingObligation - fromCredit - fromVouch, afterFee);
  return { remainingObligation, fromCredit, fromVouch, holdback, fee, upfront: afterFee - holdback };
}

export type Cover = { fromHoldback: bigint; fromVouch: bigint; fromReserve: bigint; shortfall: bigint };

export function coverMissing(missing: bigint, holdback: bigint, vouchFree: bigint, reserve: bigint): Cover {
  const fromHoldback = min(missing, holdback);
  let left = missing - fromHoldback;
  const fromVouch = min(left, vouchFree);
  left -= fromVouch;
  const fromReserve = min(left, reserve);
  return { fromHoldback, fromVouch, fromReserve, shortfall: left - fromReserve };
}

export function upfrontBps(upfront: bigint, pot: bigint): number {
  if (pot === 0n) return 0;
  const v = (upfront * BPS) / pot;
  return Number(v > BPS ? BPS : v);
}

/** Dollars (6-decimal stablecoins) as a display string. */
export function usd(amount: bigint, digits = 2): string {
  const neg = amount < 0n;
  const abs = neg ? -amount : amount;
  const whole = abs / 1_000_000n;
  const frac = Number(abs % 1_000_000n) / 1_000_000;
  const s = (Number(whole) + frac).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${neg ? '-' : ''}$${s}`;
}
