/**
 * Hazelnotch circle simulation: sweep driver.
 *
 *   npx tsx sim/run.ts                  full run (20,000 circles per cell)
 *   npx tsx sim/run.ts --circles=2000   quick run
 *   npx tsx sim/run.ts --seed=other     a different, equally reproducible draw
 *   npx tsx sim/run.ts --out=some/dir   write somewhere other than results/
 *
 * Writes results/sim.json and results/sim-summary.md next to this folder.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ASSUMPTIONS,
  BEHAVIOUR,
  DEFAULT_CIRCLES_PER_CELL,
  DEFAULT_JOURNEYS,
  DEFAULT_SEED,
  HEADLINE,
  JOURNEY,
  PROTOCOL,
  SENSITIVITY,
  SWEEP,
  headlineFor,
} from "./config.ts";
import {
  type CellParams,
  type MemberTrace,
  NEVER,
  POLICIES,
  type Policy,
  creditLine,
  drawCircle,
  drawShockRound,
  newOutcome,
  runCircle,
} from "./model.ts";
import { makeRng } from "./prng.ts";
import { buildSummary, flagsForJson, uniqueCells } from "./report.ts";
import { selfCheck } from "./selfcheck.ts";
import { type PolicySummary, PolicyAgg, pairedDiff } from "./stats.ts";

// ---------------------------------------------------------------- arguments

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
}
const SEED = arg("seed") ?? DEFAULT_SEED;
const CIRCLES = Number(arg("circles") ?? DEFAULT_CIRCLES_PER_CELL);
const JOURNEYS = Number(arg("journeys") ?? DEFAULT_JOURNEYS);
if (!Number.isInteger(CIRCLES) || CIRCLES < 1) throw new Error("--circles must be a positive integer");
if (!Number.isInteger(JOURNEYS) || JOURNEYS < 1) throw new Error("--journeys must be a positive integer");

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(arg("out") ?? resolve(HERE, "..", "results"));

// ---------------------------------------------------------------- cells

export interface CellResult {
  key: string;
  params: CellParams;
  /** Label the circles were drawn from; identical across p_walk and kappa. */
  rngLabel: string;
  circles: number;
  policies: Record<Policy, PolicySummary>;
  /** Paired (same-circle) differences in loss per $100. */
  paired: {
    hazelnotchMinusNaive: { mean: number; ci95: number };
    hazelnotchMinusCollateral: { mean: number; ci95: number };
  };
}

export function cellKey(p: CellParams): string {
  return `${p.population}|n=${p.n}|c=${p.c}|pWalk=${p.pWalk}|pShock=${p.pShock}|kappa=${p.kappa}|hist=${p.historySignal ? 1 : 0}`;
}

function runCell(p: CellParams): CellResult {
  const rngLabel = `${SEED}|pop=${p.population}|n=${p.n}|c=${p.c}|pShock=${p.pShock}|hist=${p.historySignal ? 1 : 0}`;
  const rng = makeRng(rngLabel);
  const aggs = Object.fromEntries(POLICIES.map((pol) => [pol, new PolicyAgg(CIRCLES, p.n, p.c)])) as Record<
    Policy,
    PolicyAgg
  >;
  const o = newOutcome();
  for (let i = 0; i < CIRCLES; i++) {
    const cir = drawCircle(rng, p, BEHAVIOUR, PROTOCOL);
    for (const pol of POLICIES) {
      runCircle(pol, cir, p, PROTOCOL, o, aggs[pol].pushMemberLoss);
      aggs[pol].add(o);
    }
  }
  const policies = Object.fromEntries(POLICIES.map((pol) => [pol, aggs[pol].summary()])) as Record<
    Policy,
    PolicySummary
  >;
  for (const pol of POLICIES) {
    const ch = policies[pol].checks;
    if (ch.maxConservationError > 1e-6 || ch.integrityErrors > 0) {
      throw new Error(`accounting check failed in ${cellKey(p)} / ${pol}: ${JSON.stringify(ch)}`);
    }
  }
  return {
    key: cellKey(p),
    params: p,
    rngLabel,
    circles: CIRCLES,
    policies,
    paired: {
      hazelnotchMinusNaive: pairedDiff(aggs.hazelnotch.lossValues(), aggs.naive.lossValues()),
      hazelnotchMinusCollateral: pairedDiff(aggs.hazelnotch.lossValues(), aggs.collateral.lossValues()),
    },
  };
}

// ---------------------------------------------------------------- credit journey

export interface JourneyFixedRow {
  circle: number;
  creditLine: number;
  rounds: { round: number; R: number; hazelnotch: number; collateral: number; naive: number }[];
}

export interface JourneyMcRow {
  circle: number;
  journeys: number;
  /** Journeys where the member reached this circle with a clean record so far. */
  shareCleanRecord: number;
  meanCreditLine: number;
  meanPayoutRoundHazelnotch: number;
  sharePaidInRound0Hazelnotch: number;
  /** Mean upfront / pot at the member's own Hazelnotch payout. */
  upfrontShareHazelnotch: number;
  /** Full collateral, if it paid this member in the same round Hazelnotch did. */
  upfrontShareCollateralSameRound: number;
  /** Full collateral in its own (join-order) slot for this member. */
  upfrontShareCollateralOwnSlot: number;
  meanPayoutRoundCollateral: number;
  /** Mean USDC up front at the member's Hazelnotch payout. */
  upfrontUsdcHazelnotch: number;
  upfrontUsdcCollateralOwnSlot: number;
  /** Share of journeys where the member was paid in this circle (slot not cancelled, no hardship first). */
  sharePaid: number;
}

function journeyFixed(): JourneyFixedRow[] {
  const { n, c } = HEADLINE;
  const pot = n * c;
  const fee = (pot * PROTOCOL.feeBps) / 10_000;
  const rows: JourneyFixedRow[] = [];
  for (let t = 0; t < JOURNEY.circles; t++) {
    const L = creditLine(t * n * c, 0, PROTOCOL);
    const rounds = [0, Math.floor(n / 2), n - 1].map((k) => {
      const R = (n - 1 - k) * c;
      const hold = Math.min(R - Math.min(R, L), pot - fee);
      return {
        round: k,
        R,
        hazelnotch: (pot - fee - hold) / pot,
        collateral: (pot - Math.min(R, pot)) / pot,
        naive: 1,
      };
    });
    rows.push({ circle: t + 1, creditLine: L, rounds });
  }
  return rows;
}

function journeyMonteCarlo(withHardship: boolean): JourneyMcRow[] {
  const peerCell: CellParams = headlineFor(JOURNEY.peerPopulation);
  const { n, c } = peerCell;
  const rng = makeRng(`${SEED}|journey|hardship=${withHardship ? 1 : 0}`);
  const acc = Array.from({ length: JOURNEY.circles }, () => ({
    reached: 0,
    clean: 0,
    L: 0,
    paid: 0,
    roundHz: 0,
    round0: 0,
    shareHz: 0,
    shareFcSame: 0,
    shareFcOwn: 0,
    fcPaid: 0,
    roundFc: 0,
    usdcHz: 0,
    usdcFcOwn: 0,
  }));
  const o = newOutcome();
  const trace: MemberTrace[] = [];
  for (let j = 0; j < JOURNEYS; j++) {
    let paidOnTime = 0;
    let missed = 0;
    for (let t = 0; t < JOURNEY.circles; t++) {
      const a = acc[t];
      const cir = drawCircle(rng, peerCell, BEHAVIOUR, PROTOCOL);
      const me = Math.floor(rng() * n);
      const L = creditLine(paidOnTime, missed, PROTOCOL);
      cir.opportunistic[me] = 0;
      cir.L[me] = L;
      cir.V[me] = 0;
      cir.voucher[me] = -1;
      cir.walkU[me] = 1;
      const shock = drawShockRound(rng, peerCell.pShock);
      cir.shockRound[me] = withHardship ? shock : NEVER;
      a.reached++;
      if (missed === 0) a.clean++;
      a.L += L;

      runCircle("collateral", cir, peerCell, PROTOCOL, o, undefined, trace);
      const fc = trace[me];
      if (fc.received && fc.pot > 0) {
        a.fcPaid++;
        a.shareFcOwn += fc.upfront / fc.pot;
        a.usdcFcOwn += fc.upfront;
        a.roundFc += fc.slot;
      }

      runCircle("hazelnotch", cir, peerCell, PROTOCOL, o, undefined, trace);
      const hz = trace[me];
      if (hz.received && hz.pot > 0) {
        a.paid++;
        a.roundHz += hz.slot;
        if (hz.slot === 0) a.round0++;
        a.shareHz += hz.upfront / hz.pot;
        a.usdcHz += hz.upfront;
        const R = (n - 1 - hz.slot) * c;
        a.shareFcSame += (hz.pot - Math.min(R, hz.pot)) / hz.pot;
      }
      // The member's record after this circle (Hazelnotch is the system keeping it).
      if (hz.stoppedAt === NEVER) {
        paidOnTime += n * c;
      } else {
        paidOnTime += hz.stoppedAt * c;
        missed += (n - hz.stoppedAt) * c;
      }
    }
  }
  return acc.map((a, t) => ({
    circle: t + 1,
    journeys: a.reached,
    shareCleanRecord: a.clean / a.reached,
    meanCreditLine: a.L / a.reached,
    meanPayoutRoundHazelnotch: a.roundHz / (a.paid || 1),
    sharePaidInRound0Hazelnotch: a.round0 / (a.paid || 1),
    upfrontShareHazelnotch: a.shareHz / (a.paid || 1),
    upfrontShareCollateralSameRound: a.shareFcSame / (a.paid || 1),
    upfrontShareCollateralOwnSlot: a.shareFcOwn / (a.fcPaid || 1),
    meanPayoutRoundCollateral: a.roundFc / (a.fcPaid || 1),
    upfrontUsdcHazelnotch: a.usdcHz / (a.paid || 1),
    upfrontUsdcCollateralOwnSlot: a.usdcFcOwn / (a.fcPaid || 1),
    sharePaid: a.paid / a.reached,
  }));
}

// ---------------------------------------------------------------- main

const t0 = performance.now();

const check = selfCheck();
for (const cs of check.cases) {
  console.log(`${cs.pass ? "ok  " : "FAIL"}  ${cs.name}  (expected ${cs.expected}; got ${cs.got})`);
}
if (!check.passed) {
  console.error("self-check failed; not running the sweep");
  process.exit(1);
}

const mainCells: CellResult[] = [];
for (const population of SWEEP.populations) {
  for (const n of SWEEP.n) {
    for (const pShock of SWEEP.pShock) {
      for (const pWalk of SWEEP.pWalk) {
        mainCells.push(
          runCell({ population, n, c: SWEEP.c, pWalk, pShock, kappa: SWEEP.kappa, historySignal: SWEEP.historySignal }),
        );
      }
    }
  }
  console.log(`main sweep: ${population} done (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
}

// A sensitivity cell that is also a main-sweep cell has the same label and the
// same numbers; reuse it instead of drawing it twice.
const byKey = new Map(mainCells.map((c) => [c.key, c]));
const cellOnce = (p: CellParams): CellResult => byKey.get(cellKey(p)) ?? runCell(p);

const kappaCells: CellResult[] = [];
for (const population of SENSITIVITY.kappaPopulations) {
  for (const kappa of SENSITIVITY.kappa) {
    for (const pWalk of SWEEP.pWalk) {
      kappaCells.push(cellOnce({ ...headlineFor(population), kappa, pWalk }));
    }
  }
}
console.log(`kappa sensitivity done (${((performance.now() - t0) / 1000).toFixed(1)}s)`);

const historyCells: CellResult[] = [];
for (const population of SENSITIVITY.historySignalPopulations) {
  for (const kappa of SENSITIVITY.historySignalKappa) {
    for (const pWalk of SWEEP.pWalk) {
      historyCells.push(cellOnce({ ...headlineFor(population), kappa, pWalk, historySignal: true }));
    }
  }
}
console.log(`history-signal sensitivity done (${((performance.now() - t0) / 1000).toFixed(1)}s)`);

const journey = {
  member: "reliable (never walks), starts with no history, L = 0",
  peers: `${JOURNEY.peerPopulation} population at n=${HEADLINE.n}, c=${HEADLINE.c}, p_walk=${HEADLINE.pWalk}, p_shock=${HEADLINE.pShock}, kappa=${HEADLINE.kappa}`,
  fixedRounds: journeyFixed(),
  monteCarlo: {
    journeys: JOURNEYS,
    cleanPath: journeyMonteCarlo(false),
    withHardship: journeyMonteCarlo(true),
  },
};
console.log(`journey done (${((performance.now() - t0) / 1000).toFixed(1)}s)`);

const runtimeMs = performance.now() - t0;

const results = {
  meta: {
    model: "hazelnotch-circle-sim",
    modelVersion: 1,
    note: "Modeled result from a Monte Carlo simulation. Not observed data.",
    seed: SEED,
    circlesPerCell: CIRCLES,
    journeys: JOURNEYS,
    generatedAt: new Date().toISOString(),
    runtimeMs: Math.round(runtimeMs),
    node: process.version,
    command: `npx tsx sim/run.ts${CIRCLES !== DEFAULT_CIRCLES_PER_CELL ? ` --circles=${CIRCLES}` : ""}${SEED !== DEFAULT_SEED ? ` --seed=${SEED}` : ""}${JOURNEYS !== DEFAULT_JOURNEYS ? ` --journeys=${JOURNEYS}` : ""}`,
    reproducibility:
      "All randomness comes from sfc32 streams seeded by text labels (cell.rngLabel). Same seed and code give identical numbers; only generatedAt and runtimeMs change.",
  },
  assumptions: ASSUMPTIONS,
  params: {
    protocol: PROTOCOL,
    behaviour: BEHAVIOUR,
    sweep: SWEEP,
    headline: HEADLINE,
    sensitivity: SENSITIVITY,
    journey: JOURNEY,
  },
  selfCheck: check,
  cells: mainCells,
  sensitivity: { kappa: kappaCells, historySignal: historyCells },
  journey,
  flags: flagsForJson([...mainCells, ...kappaCells, ...historyCells]),
};

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, "sim.json"), `${JSON.stringify(results, null, 2)}\n`);
writeFileSync(join(OUT_DIR, "sim-summary.md"), buildSummary(results));

console.log(
  `\n${uniqueCells([...mainCells, ...kappaCells, ...historyCells]).length} distinct cells x ${CIRCLES} circles x ${POLICIES.length} policies in ${(runtimeMs / 1000).toFixed(1)}s`,
);
console.log(`wrote ${join(OUT_DIR, "sim.json")}`);
console.log(`wrote ${join(OUT_DIR, "sim-summary.md")}`);

export type Results = typeof results;
