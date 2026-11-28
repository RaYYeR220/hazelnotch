/**
 * Every knob of the model, in one place. All of it is copied into
 * results/sim.json and printed at the top of results/sim-summary.md.
 * Nothing here was tuned against the output.
 */

import type { BehaviourParams, CellParams, Population, ProtocolParams } from "./model.ts";

export const DEFAULT_SEED = "hazelnotch-sim-v1";
export const DEFAULT_CIRCLES_PER_CELL = 20_000;
export const DEFAULT_JOURNEYS = 20_000;

export const PROTOCOL: ProtocolParams = {
  feeBps: 100,
  creditRatio: 0.5,
  creditCap: 500,
  defaultPenalty: 2,
};

export const BEHAVIOUR: BehaviourParams = {
  opportunisticShare: 0.5,
  seasonedPriorMax: 3,
  mixNewcomerShare: 0.5,
  vouchProb: 0.5,
  vouchUnits: 2,
};

export const SWEEP = {
  populations: ["first", "seasoned", "mix"] as Population[],
  n: [5, 8, 12],
  c: 50,
  pShock: [0.005, 0.02],
  pWalk: [0, 0.05, 0.1, 0.2, 0.3],
  kappa: 1.0,
  historySignal: false,
};

export const HEADLINE: CellParams = {
  population: "seasoned",
  n: 8,
  c: 50,
  pWalk: 0.1,
  pShock: 0.02,
  kappa: 1.0,
  historySignal: false,
};

/** Extra runs around the headline cell. */
export const SENSITIVITY = {
  kappa: [0, 0.5, 1, 2],
  kappaPopulations: ["seasoned", "mix"] as Population[],
  historySignalKappa: [0, 1],
  historySignalPopulations: ["seasoned"] as Population[],
};

/** One reliable member followed across consecutive circles. */
export const JOURNEY = {
  circles: 5,
  /** Peers are drawn from this population at the headline n, c, p_walk, p_shock. */
  peerPopulation: "seasoned" as Population,
};

export const ASSUMPTIONS: string[] = [
  "This is a modeled result from a Monte Carlo simulation, not data from real circles. Every number depends on the behaviour model below.",
  "Money is USDC at exactly $1. No interest, no time value of money, no gas, no price or custody risk. A dollar received in round 0 counts the same as a dollar at the end, so upfront share is reported separately from losses.",
  "Circle: n members, contribution c per round, n rounds; every member pays in every round including their own payout round; round k's recipient still owes R = (n-1-k)*c afterwards.",
  "Payout order: naive and full collateral pay in join order (random with respect to type and history). Hazelnotch pays by (L + V) descending, ties by join order.",
  "Naive: recipient gets the whole pot. Full collateral: min(R, pot) is escrowed and auto-pays the recipient's later contributions; the rest is paid up front; no fee. Hazelnotch: fee = pot * fee_bps / 10,000 to the circle reserve; unsecured = min(R, L + V); holdback = min(R - unsecured, pot - fee); upfront = pot - fee - holdback.",
  "A recipient with holdback pays their unsecured part from their wallet first; the escrow auto-pays the remaining rounds. Coverage on default is the same as if the escrow were used only on default.",
  "When a member stops paying, each missing c is covered by their remaining holdback, then cash vouched for them (Hazelnotch only), then the circle reserve (Hazelnotch only). Whatever is left is a shortfall: that round's pot is smaller.",
  "If a member stops paying before their turn, their slot is cancelled; the round still runs and its pot is held by the circle until close (same rule for all three policies).",
  "Close-of-circle settlement (same for all policies): unused escrow returns to its owner, unused vouch cash to its voucher; then everything the circle still holds (cancelled-slot pots, plus the reserve under Hazelnotch) first makes honest members whole, then refunds members who left before their turn at par (from cancelled-slot pots only), then is split equally among honest members. This backstop helps naive circles too.",
  "Honest member = never stopped paying in this circle. Loss = max(0, -(cash received - cash paid)) after settlement, including vouch cash a member lost backing someone else and Hazelnotch fees not returned. Losses under half a cent are treated as zero (float noise).",
  "Loss per $100 = 100 * (sum of honest members' losses) / (number of honest members * n * c), per circle. Mean is over circles (95% CI = 1.96 * SD / sqrt(circles)); p95 is the nearest-rank 95th percentile over circles; the member-level p95/p99 in sim.json rank individual honest members instead.",
  "Types: each member is opportunistic with probability opportunisticShare, otherwise reliable. Reliable members never walk. An opportunistic member walks right after their payout (stops paying from the next round) with probability p_walk, but only if walking pays: upfront - contributions_paid_so_far > future_credit_value. future_credit_value = kappa * L under Hazelnotch (L = their current credit line) and 0 under naive and full collateral, where there is no credit to lose. So the effective walk rate when walking pays is opportunisticShare * p_walk.",
  "Hardship: every member, of either type, independently stops paying for good at the start of any round with probability p_shock per round. Hardship does not depend on policy, so the same member is hit in the same round under all three policies.",
  "Credit line: L = max(0, min(cap, ratio * paid_on_time_total) - penalty * defaulted_amount). History: each prior circle had the same n and c; in each, the member defaulted with probability 1 - (1 - p_shock)^n (hardship only); a default happened at a uniform round d, so d*c counts as paid on time and (n-d)*c as defaulted.",
  "By default history carries no signal about type: opportunistic and reliable members have identically distributed histories. A sensitivity run turns on a history signal (opportunistic members' past circles also show a walk with probability p_walk).",
  "Populations: first = everyone has no history (L = 0), no vouches. seasoned = Uniform{0..3} prior circles each, no vouches. mix = half newcomers (0 prior circles), half with Uniform{1..3}; each member with L > 0 vouches, with probability vouchProb, vouchUnits * c of cash for one random member with L = 0. Vouchers cannot see type.",
  "Common random numbers: within a cell, all three policies run on the same drawn circles (same members, histories, hardship rounds and walk coins). Circles are also identical across p_walk and kappa values, so differences between those cells are not sampling noise.",
  "Not modeled: collusion between members, Sybil identities or deliberate credit farming beyond what kappa captures, social or legal recourse against defaulters, members re-joining after a walk, partial payments, late-but-recovered payments, reserve or escrow yield, and on-chain execution risk.",
];

export function headlineFor(population: Population): CellParams {
  return { ...HEADLINE, population };
}
