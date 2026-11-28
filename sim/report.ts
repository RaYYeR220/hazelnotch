/**
 * Renders results/sim-summary.md from the results object. Every sentence that
 * states a number reads it from the results; nothing is typed in by hand.
 */

import type { CellParams, Policy } from "./model.ts";
import type { CellResult, JourneyFixedRow, JourneyMcRow, Results } from "./run.ts";

const POLICY_NAME: Record<Policy, string> = {
  naive: "Naive (full pot up front)",
  collateral: "Full collateral",
  hazelnotch: "Hazelnotch (credit-scaled holdback)",
};
const SHORT: Record<Policy, string> = { naive: "Naive", collateral: "Collateral", hazelnotch: "Hazelnotch" };
const ORDER: Policy[] = ["naive", "collateral", "hazelnotch"];

const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "n/a");
const pct = (x: number, d = 1) => (Number.isFinite(x) ? `${(100 * x).toFixed(d)}%` : "n/a");
const usd = (x: number) => `$${x.toFixed(2)}`;

function same(a: CellParams, b: Partial<CellParams>): boolean {
  return (Object.keys(b) as (keyof CellParams)[]).every((k) => a[k] === b[k]);
}
/** Sensitivity grids re-run some main-sweep cells (same label, same numbers); count each once. */
export function uniqueCells(cells: CellResult[]): CellResult[] {
  const seen = new Set<string>();
  return cells.filter((c) => (seen.has(c.key) ? false : (seen.add(c.key), true)));
}

function find(cells: CellResult[], q: Partial<CellParams>): CellResult {
  const hit = cells.find((c) => same(c.params, q));
  if (!hit) throw new Error(`no cell for ${JSON.stringify(q)}`);
  return hit;
}

function table(head: string[], rows: string[][], align?: ("l" | "r")[]): string {
  const al = align ?? head.map((_, i) => (i === 0 ? "l" : "r"));
  const sep = al.map((a) => (a === "l" ? ":---" : "---:"));
  return [head, sep, ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
}

function describe(p: CellParams): string {
  return `${p.population}, n=${p.n}, p_walk=${p.pWalk}, p_shock=${p.pShock}, kappa=${p.kappa}${p.historySignal ? ", history signal on" : ""}`;
}

function reserveCell(c: CellResult, pol: Policy): string {
  if (pol !== "hazelnotch") return "n/a (no reserve)";
  const r = c.policies.hazelnotch.reserve;
  return `${pct(r.utilisation)} of fees drawn; tapped in ${pct(r.shareCirclesTapped)} of circles`;
}

function policyTable(c: CellResult): string {
  const mid = c.policies.naive.upfrontShare.roundMidIndex;
  const rows = ORDER.map((pol) => {
    const s = c.policies[pol];
    return [
      POLICY_NAME[pol],
      `${f2(s.honestLossPer100.mean)} ± ${f2(s.honestLossPer100.ci95)}`,
      f2(s.honestLossPer100.p95),
      pct(s.shareCirclesAnyHonestLoss),
      pct(s.upfrontShare.round0),
      pct(s.upfrontShare.roundMid),
      reserveCell(c, pol),
      s.perCircle.walks.toFixed(3),
      (s.perCircle.hardshipBeforePayout + s.perCircle.hardshipAfterPayout).toFixed(3),
    ];
  });
  return table(
    [
      "Policy",
      "Honest loss per $100, mean ± 95% CI",
      "Honest loss per $100, p95 over circles",
      "Circles where an honest member lost money",
      "Upfront share, round 0",
      `Upfront share, round ${mid}`,
      "Reserve utilisation",
      "Walks per circle",
      "Hardship stops per circle",
    ],
    rows,
  );
}

function headlineReading(c: CellResult, noWalkers: CellResult): string[] {
  const nv = c.policies.naive;
  const fc = c.policies.collateral;
  const hz = c.policies.hazelnotch;
  const out: string[] = [];
  const ratio = nv.honestLossPer100.mean > 0 ? hz.honestLossPer100.mean / nv.honestLossPer100.mean : NaN;
  out.push(
    `Honest members lose ${f2(nv.honestLossPer100.mean)} per $100 under naive, ${f2(hz.honestLossPer100.mean)} under Hazelnotch (${pct(ratio, 0)} of naive) and ${f2(fc.honestLossPer100.mean)} under full collateral. Paired over the same circles, Hazelnotch minus naive = ${f2(c.paired.hazelnotchMinusNaive.mean)} ± ${f2(c.paired.hazelnotchMinusNaive.ci95)}; Hazelnotch minus full collateral = ${f2(c.paired.hazelnotchMinusCollateral.mean)} ± ${f2(c.paired.hazelnotchMinusCollateral.ci95)}.`,
  );
  out.push(
    `The round-0 recipient gets ${pct(hz.upfrontShare.round0)} of the pot up front under Hazelnotch, ${pct(fc.upfrontShare.round0)} under full collateral and ${pct(nv.upfrontShare.round0)} under naive. In round ${hz.upfrontShare.roundMidIndex}: ${pct(hz.upfrontShare.roundMid)} / ${pct(fc.upfrontShare.roundMid)} / ${pct(nv.upfrontShare.roundMid)}.`,
  );
  if (hz.perCircle.walks === 0) {
    out.push(
      `No opportunist walks under Hazelnotch in this cell. That follows from the walk rule, not from luck: with no vouch, walking gains at most min(R, L) - fee, which is always below kappa * L when kappa >= 1. So every Hazelnotch loss here comes from hardship defaults by members holding unsecured credit. If members value their credit line at less than face value (kappa < 1), they do walk; see the kappa table.`,
    );
  } else {
    out.push(
      `Opportunists walk ${hz.perCircle.walks.toFixed(3)} times per circle under Hazelnotch vs ${nv.perCircle.walks.toFixed(3)} under naive.`,
    );
  }
  const z = noWalkers.policies;
  out.push(
    `Hardship alone is not free under Hazelnotch. With p_walk = 0 (same circles), honest loss is ${f2(z.hazelnotch.honestLossPer100.mean)} per $100 under Hazelnotch vs ${f2(z.naive.honestLossPer100.mean)} under naive and ${f2(z.collateral.honestLossPer100.mean)} under full collateral: Hazelnotch pays its most credited members first and leaves up to L of what they owe unsecured, so a hardship default right after a credited payout is a real loss. The gap to naive is much smaller here than when opportunists are present.`,
  );
  out.push(
    `Credit losses: a member who had already been paid left contributions that no holdback, vouch or reserve covered in ${pct(hz.uncovered.afterPayoutShareCircles)} of Hazelnotch circles (${usd(hz.uncovered.afterPayoutPerCircle)} per circle) vs ${pct(nv.uncovered.afterPayoutShareCircles)} of naive circles (${usd(nv.uncovered.afterPayoutPerCircle)} per circle) and ${pct(fc.uncovered.afterPayoutShareCircles)} under full collateral. Close-of-circle settlement then makes part of that good from cancelled-slot pots and the reserve; the loss columns above are after settlement.`,
  );
  out.push(
    `The reserve is small: ${usd(hz.reserve.feesPerCircle)} of fees per circle. It is tapped in ${pct(hz.reserve.shareCirclesTapped)} of circles and ${pct(hz.reserve.utilisation)} of all fees collected were spent covering missing contributions; ${pct(hz.reserve.shareOfDrawsBeforePayout)} of those draws covered members who stopped before their own turn (whose cancelled slot repays the circle at close), the rest covered members who had already been paid. Whatever is not used is returned to honest members at close.`,
  );
  out.push(
    `Members who leave before their turn (hardship) are refunded at par from their cancelled slot's pot after honest members are made whole. What they did not get back: ${usd(nv.leftEarly.lossPerCircle)} per circle under naive, ${usd(fc.leftEarly.lossPerCircle)} under full collateral, ${usd(hz.leftEarly.lossPerCircle)} under Hazelnotch. This is not counted in the honest-loss columns.`,
  );
  return out;
}

function pWalkTable(cells: CellResult[], base: CellParams, pWalks: number[]): string {
  const rows = pWalks.map((pw) => {
    const c = find(cells, { ...base, pWalk: pw });
    const r = [String(pw)];
    for (const pol of ORDER) {
      const s = c.policies[pol];
      r.push(f2(s.honestLossPer100.mean), f2(s.honestLossPer100.p95), pct(s.shareCirclesAnyHonestLoss));
    }
    r.push(pct(c.policies.hazelnotch.upfrontShare.round0), c.policies.hazelnotch.perCircle.walks.toFixed(3));
    return r;
  });
  const head = ["p_walk"];
  for (const pol of ORDER) head.push(`${SHORT[pol]} mean`, `${SHORT[pol]} p95`, `${SHORT[pol]} any loss`);
  head.push("Hazelnotch round-0 upfront", "Hazelnotch walks/circle");
  return table(head, rows);
}

function kappaTable(cells: CellResult[], base: CellParams, kappas: number[], pWalks: number[]): string {
  const rows: string[][] = [];
  const cellText = (c: CellResult, pol: Policy) =>
    `${f2(c.policies[pol].honestLossPer100.mean)} (${pct(c.policies[pol].shareCirclesAnyHonestLoss)})`;
  // naive and collateral do not depend on kappa; take them from the kappa = 1 row.
  for (const pol of ["naive", "collateral"] as Policy[]) {
    rows.push([SHORT[pol], ...pWalks.map((pw) => cellText(find(cells, { ...base, kappa: 1, pWalk: pw }), pol))]);
  }
  for (const k of kappas) {
    rows.push([
      `Hazelnotch, kappa=${k}`,
      ...pWalks.map((pw) => {
        const c = find(cells, { ...base, kappa: k, pWalk: pw });
        return `${cellText(c, "hazelnotch")}; ${c.policies.hazelnotch.perCircle.walks.toFixed(2)} walks`;
      }),
    ]);
  }
  return table(["Policy", ...pWalks.map((p) => `p_walk=${p}`)], rows);
}

function journeyFixedTable(rows: JourneyFixedRow[]): string {
  const rounds = rows[0].rounds;
  const head = ["Circle", "Credit line L at start"];
  for (const r of rounds) head.push(`Round ${r.round} (R=${r.R}): Hazelnotch`, `Round ${r.round}: full collateral`);
  return table(
    head,
    rows.map((row) => [
      String(row.circle),
      usd(row.creditLine),
      ...row.rounds.flatMap((r) => [pct(r.hazelnotch), pct(r.collateral)]),
    ]),
  );
}

function journeyMcTable(rows: JourneyMcRow[], withRecord: boolean): string {
  const head = ["Circle"];
  if (withRecord) head.push("Clean record so far");
  head.push(
    "Mean L at start",
    "Hazelnotch payout round (mean)",
    "Paid in round 0",
    "Upfront share at Hazelnotch payout",
    "Full collateral, same round",
    "Full collateral, own join-order slot",
    "Upfront USDC, Hazelnotch",
    "Upfront USDC, full collateral own slot",
  );
  return table(
    head,
    rows.map((r) => {
      const out = [String(r.circle)];
      if (withRecord) out.push(pct(r.shareCleanRecord));
      out.push(
        usd(r.meanCreditLine),
        r.meanPayoutRoundHazelnotch.toFixed(2),
        pct(r.sharePaidInRound0Hazelnotch),
        pct(r.upfrontShareHazelnotch),
        pct(r.upfrontShareCollateralSameRound),
        pct(r.upfrontShareCollateralOwnSlot),
        usd(r.upfrontUsdcHazelnotch),
        usd(r.upfrontUsdcCollateralOwnSlot),
      );
      return out;
    }),
  );
}

interface Flag {
  cell: CellResult;
  metric: string;
  hazelnotch: number;
  other: number;
  note: string;
}

export function worseFlags(all: CellResult[]) {
  const vsNaive: Flag[] = [];
  const vsCollateralLoss: Flag[] = [];
  const vsCollateralUpfront: Flag[] = [];
  let hzR0Min = Infinity;
  let hzR0Max = -Infinity;
  let hzMidMin = Infinity;
  let hzMidMax = -Infinity;
  for (const c of all) {
    const hz = c.policies.hazelnotch;
    const nv = c.policies.naive;
    const fc = c.policies.collateral;
    hzR0Min = Math.min(hzR0Min, hz.upfrontShare.round0);
    hzR0Max = Math.max(hzR0Max, hz.upfrontShare.round0);
    hzMidMin = Math.min(hzMidMin, hz.upfrontShare.roundMid);
    hzMidMax = Math.max(hzMidMax, hz.upfrontShare.roundMid);
    const d = c.paired.hazelnotchMinusNaive;
    if (d.mean > 1e-9) {
      vsNaive.push({
        cell: c,
        metric: "mean loss per $100",
        hazelnotch: hz.honestLossPer100.mean,
        other: nv.honestLossPer100.mean,
        note: d.mean - d.ci95 > 0 ? "significant (paired 95% CI excludes 0)" : "within noise (paired 95% CI includes 0)",
      });
    }
    if (hz.honestLossPer100.p95 > nv.honestLossPer100.p95 + 1e-9) {
      vsNaive.push({ cell: c, metric: "p95 loss per $100", hazelnotch: hz.honestLossPer100.p95, other: nv.honestLossPer100.p95, note: "" });
    }
    if (hz.shareCirclesAnyHonestLoss > nv.shareCirclesAnyHonestLoss + 1e-9) {
      vsNaive.push({
        cell: c,
        metric: "share of circles with any honest loss",
        hazelnotch: hz.shareCirclesAnyHonestLoss,
        other: nv.shareCirclesAnyHonestLoss,
        note: "",
      });
    }
    const dc = c.paired.hazelnotchMinusCollateral;
    if (dc.mean > 1e-9) {
      vsCollateralLoss.push({
        cell: c,
        metric: "mean loss per $100",
        hazelnotch: hz.honestLossPer100.mean,
        other: fc.honestLossPer100.mean,
        note: dc.mean - dc.ci95 > 0 ? "significant" : "within noise",
      });
    }
    if (hz.upfrontShare.round0 < fc.upfrontShare.round0 - 1e-9) {
      vsCollateralUpfront.push({ cell: c, metric: "round-0 upfront share", hazelnotch: hz.upfrontShare.round0, other: fc.upfrontShare.round0, note: "" });
    }
    if (hz.upfrontShare.roundMid < fc.upfrontShare.roundMid - 1e-9) {
      vsCollateralUpfront.push({
        cell: c,
        metric: `round-${hz.upfrontShare.roundMidIndex} upfront share`,
        hazelnotch: hz.upfrontShare.roundMid,
        other: fc.upfrontShare.roundMid,
        note: "",
      });
    }
  }
  return { vsNaive, vsCollateralLoss, vsCollateralUpfront, hzR0Min, hzR0Max, hzMidMin, hzMidMax };
}

/** Flags in a JSON-friendly shape for results/sim.json. */
export function flagsForJson(all: CellResult[]) {
  const f = worseFlags(uniqueCells(all));
  const slim = (xs: Flag[]) =>
    xs.map((x) => ({ cell: x.cell.key, metric: x.metric, hazelnotch: x.hazelnotch, other: x.other, note: x.note }));
  return {
    hazelnotchWorseThanNaiveOnLoss: slim(f.vsNaive),
    hazelnotchWorseThanCollateralOnLoss: slim(f.vsCollateralLoss),
    hazelnotchLowerUpfrontThanCollateral: slim(f.vsCollateralUpfront),
    hazelnotchUpfrontRange: { round0: [f.hzR0Min, f.hzR0Max], roundMid: [f.hzMidMin, f.hzMidMax] },
    note: "Naive always pays 100% up front, so Hazelnotch is lower than naive on upfront share in every cell.",
  };
}

function flagRows(flags: Flag[], limit = 40): string {
  const fmt = (f: Flag, x: number) => (f.metric.includes("share") ? pct(x) : f2(x));
  const rows = flags
    .slice(0, limit)
    .map((f) => [describe(f.cell.params), f.metric, fmt(f, f.hazelnotch), fmt(f, f.other), f.note || "-"]);
  const more = flags.length > limit ? `\n\n(${flags.length - limit} more in sim.json under flags.)` : "";
  return table(["Cell", "Metric", "Hazelnotch", "Other policy", "Note"], rows, ["l", "l", "r", "r", "l"]) + more;
}

function fullSweepTable(cells: CellResult[]): string {
  const rows = cells.map((c) => {
    const p = c.params;
    const nv = c.policies.naive;
    const fc = c.policies.collateral;
    const hz = c.policies.hazelnotch;
    return [
      p.population,
      String(p.n),
      String(p.pShock),
      String(p.pWalk),
      f2(nv.honestLossPer100.mean),
      f2(fc.honestLossPer100.mean),
      f2(hz.honestLossPer100.mean),
      f2(nv.honestLossPer100.p95),
      f2(hz.honestLossPer100.p95),
      pct(nv.shareCirclesAnyHonestLoss),
      pct(fc.shareCirclesAnyHonestLoss),
      pct(hz.shareCirclesAnyHonestLoss),
      `${pct(fc.upfrontShare.round0)} / ${pct(hz.upfrontShare.round0)}`,
      `${pct(fc.upfrontShare.roundMid)} / ${pct(hz.upfrontShare.roundMid)}`,
      pct(hz.reserve.utilisation),
    ];
  });
  return table(
    [
      "Population",
      "n",
      "p_shock",
      "p_walk",
      "Naive mean",
      "Collateral mean",
      "Hazelnotch mean",
      "Naive p95",
      "Hazelnotch p95",
      "Naive any loss",
      "Collateral any loss",
      "Hazelnotch any loss",
      "Round-0 upfront (collateral / Hazelnotch)",
      "Round-n/2 upfront (collateral / Hazelnotch)",
      "Hazelnotch reserve utilisation",
    ],
    rows,
    ["l", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r"],
  );
}

export function buildSummary(r: Results): string {
  const H = r.params.headline;
  const head = find(r.cells, H);
  const first = find(r.cells, { ...H, population: "first" });
  const mix = find(r.cells, { ...H, population: "mix" });
  const pWalks = r.params.sweep.pWalk;
  const allCells = uniqueCells([...r.cells, ...r.sensitivity.kappa, ...r.sensitivity.historySignal]);
  const flags = worseFlags(allCells);
  const mainFlags = worseFlags(r.cells);
  const proto = r.params.protocol;
  const beh = r.params.behaviour;
  const L: string[] = [];

  L.push("# Hazelnotch circle simulation (modeled result)");
  L.push("");
  L.push(
    `> **This is a modeled result.** It comes from a Monte Carlo simulation of savings circles under an explicit behaviour model, not from observed circles. Change the assumptions below and the numbers change. Seed \`${r.meta.seed}\`, ${r.meta.circlesPerCell.toLocaleString("en-US")} circles per cell, ${r.cells.length} main cells + ${allCells.length - r.cells.length} further sensitivity cells, each run under all three policies on the same circles. Runtime ${(r.meta.runtimeMs / 1000).toFixed(1)} s on Node ${r.meta.node}. Reproduce with \`${r.meta.command}\` from the repository root.`,
  );
  L.push("");
  L.push(
    `Self-check: ${r.selfCheck.cases.filter((c) => c.pass).length}/${r.selfCheck.cases.length} hand-worked circles match the model. Every simulated circle also passed a money-conservation check (sum of all members' nets plus anything left unallocated = 0).`,
  );
  L.push("");

  L.push("## Assumptions");
  L.push("");
  for (const a of r.assumptions) L.push(`- ${a}`);
  L.push("");

  L.push("## Parameters");
  L.push("");
  L.push(
    table(
      ["Parameter", "Value"],
      [
        ["Contribution c", `${r.params.sweep.c} USDC`],
        ["Circle sizes n", r.params.sweep.n.join(", ")],
        ["p_walk", pWalks.join(", ")],
        ["p_shock (per member per round)", r.params.sweep.pShock.join(", ")],
        ["Fee to reserve", `${proto.feeBps} bps of each paid-out pot`],
        ["Credit ratio", String(proto.creditRatio)],
        ["Credit cap", `${proto.creditCap} USDC`],
        ["Default penalty", `${proto.defaultPenalty} x defaulted amount`],
        ["kappa (main sweep)", String(r.params.sweep.kappa)],
        ["History signal (main sweep)", r.params.sweep.historySignal ? "on" : "off"],
        ["Opportunistic share", String(beh.opportunisticShare)],
        ["Seasoned prior circles", `Uniform{0..${beh.seasonedPriorMax}}`],
        ["Mix: newcomer share", String(beh.mixNewcomerShare)],
        ["Mix: vouch probability per member with credit", String(beh.vouchProb)],
        ["Mix: vouch size", `${beh.vouchUnits} x c = ${beh.vouchUnits * r.params.sweep.c} USDC`],
        ["Circles per cell", r.meta.circlesPerCell.toLocaleString("en-US")],
        ["Journeys (credit journey Monte Carlo)", r.meta.journeys.toLocaleString("en-US")],
        ["Seed", `\`${r.meta.seed}\``],
      ],
      ["l", "l"],
    ),
  );
  L.push("");

  L.push(`## Headline: ${describe(H)}, c=${H.c}`);
  L.push("");
  L.push(policyTable(head));
  L.push("");
  for (const s of headlineReading(head, find(r.cells, { ...H, pWalk: 0 }))) L.push(`- ${s}`);
  L.push("");

  L.push("## Sensitivity: p_walk");
  L.push("");
  L.push(
    `Headline cell with p_walk varied (seasoned, n=${H.n}, p_shock=${H.pShock}, kappa=${H.kappa}). Loss is per $100 contributed by honest members; "any loss" is the share of circles where at least one honest member lost money. Circles are identical across rows; only the walk coin threshold changes.`,
  );
  L.push("");
  L.push(pWalkTable(r.cells, H, pWalks));
  L.push("");

  L.push("## Sensitivity: how much members value their credit line (kappa)");
  L.push("");
  L.push(
    "An opportunist walks under Hazelnotch only if upfront - contributions paid so far > kappa * L. kappa = 1 means a member values keeping their credit line at its face value; kappa = 0 means they do not care at all (for example, someone planning to leave the platform). kappa = 0 is the worst case for Hazelnotch and the honest stress test of the holdback and reserve on their own. Cells: mean loss per $100 (share of circles with any honest loss); Hazelnotch rows also show walks per circle.",
  );
  L.push("");
  L.push(
    `Why kappa = 0 is close to naive: Hazelnotch pays the most credited members first, and the credit cap (${proto.creditCap} USDC) is above what the round-0 recipient still owes at n=${H.n} (R = ${(H.n - 1) * H.c} USDC). A member with L >= R has no holdback at all, exactly like naive, and with kappa = 0 nothing stops them walking with the full pot. The cap relative to n * c is therefore the main lever on worst-case loss; it was not tuned here.`,
  );
  L.push("");
  for (const pop of r.params.sensitivity.kappaPopulations) {
    L.push(`**${pop}** (n=${H.n}, p_shock=${H.pShock})`);
    L.push("");
    L.push(kappaTable(r.sensitivity.kappa, { ...H, population: pop }, r.params.sensitivity.kappa, pWalks));
    L.push("");
  }

  L.push("## Sensitivity: history that reveals type");
  L.push("");
  L.push(
    "The main sweep assumes history says nothing about who is opportunistic. Here opportunistic members' past circles also show a walk with probability p_walk, so they tend to have lower credit lines and are paid later. Compare with the kappa table above (same kappa, no signal) to see how much of Hazelnotch's result depends on history being informative.",
  );
  L.push("");
  for (const pop of r.params.sensitivity.historySignalPopulations) {
    L.push(`**${pop}, history signal on** (n=${H.n}, p_shock=${H.pShock})`);
    L.push("");
    L.push(
      kappaTable(
        r.sensitivity.historySignal,
        { ...H, population: pop, historySignal: true },
        r.params.sensitivity.historySignalKappa,
        pWalks,
      ),
    );
    L.push("");
  }

  L.push("## First circle: everyone starts at L = 0");
  L.push("");
  const fh = first.policies.hazelnotch;
  const ff = first.policies.collateral;
  L.push(
    `With no history, nobody has credit, so Hazelnotch holds back every remaining contribution: it behaves like full collateral, minus the ${proto.feeBps / 100}% reserve fee. That is by design: credit is earned, not assumed. At the headline parameters the round-0 recipient gets ${pct(fh.upfrontShare.round0)} up front under Hazelnotch vs ${pct(ff.upfrontShare.round0)} under full collateral, i.e. a first circle on Hazelnotch pays slightly *less* up front than full collateral. Honest loss per $100 is ${f2(fh.honestLossPer100.mean)} (Hazelnotch) vs ${f2(ff.honestLossPer100.mean)} (full collateral) vs ${f2(first.policies.naive.honestLossPer100.mean)} (naive).`,
  );
  L.push("");
  L.push(policyTable(first));
  L.push("");

  L.push("## Mixed circle with vouches");
  L.push("");
  const mh = mix.policies.hazelnotch;
  L.push(
    `Half newcomers, half seasoned; members with credit may back a newcomer with ${beh.vouchUnits * r.params.sweep.c} USDC of cash. A vouch lets a newcomer take more up front, and lets an opportunistic newcomer walk with it (with L = 0 their credit line is worth nothing to lose). The voucher's cash covers the gap, so that loss lands on an honest member and is counted in the loss columns. Per circle on average: ${usd(mh.vouch.postedPerCircle)} vouched, ${usd(mh.vouch.drawnPerCircle)} of it drawn to cover defaults.`,
  );
  L.push("");
  L.push(policyTable(mix));
  L.push("");

  L.push("## Credit journey of one reliable member");
  L.push("");
  L.push(
    `One reliable member joins ${r.params.journey.circles} circles in a row (n=${H.n}, c=${H.c}), starting with no history. Credit after each clean circle: L = min(${proto.creditCap}, ${proto.creditRatio} x paid on time). Naive is 100% up front in every row.`,
  );
  L.push("");
  const cp = r.journey.monteCarlo.cleanPath;
  L.push("**Fixed round, clean record (deterministic, full pot):** upfront share of the pot if paid in the given round.");
  L.push("");
  L.push(journeyFixedTable(r.journey.fixedRounds));
  L.push("");
  L.push(
    `**Monte Carlo, clean record:** the member never hits hardship; peers are drawn from the ${r.journey.peers}. Hazelnotch orders payouts by credit, so the member's round changes as their credit grows. Read the share together with the round: in circle 1 the member has no credit and is paid late (mean round ${cp[0].meanPayoutRoundHazelnotch.toFixed(2)} of 0-${H.n - 1}), where little is left to hold back, so the share looks high but the money comes late. By circle ${cp.length} they are paid in round 0 in ${pct(cp[cp.length - 1].sharePaidInRound0Hazelnotch)} of journeys (mean round ${cp[cp.length - 1].meanPayoutRoundHazelnotch.toFixed(2)}) and keep ${pct(cp[cp.length - 1].upfrontShareHazelnotch)} of the pot; full collateral in that same round would pay ${pct(cp[cp.length - 1].upfrontShareCollateralSameRound)}. "Own join-order slot" is what full collateral pays the member in the random slot it would give them.`,
  );
  L.push("");
  L.push(journeyMcTable(r.journey.monteCarlo.cleanPath, false));
  L.push("");
  const wh = r.journey.monteCarlo.withHardship;
  L.push(
    `**Monte Carlo, with hardship risk:** same, but the member is also exposed to p_shock = ${H.pShock} per round. A hardship default slashes their credit line (penalty ${proto.defaultPenalty} x missed amount). Only ${pct(wh[wh.length - 1].shareCleanRecord)} of reliable members still have a clean record at the start of circle ${wh.length}, so for most of them credit does not keep growing.`,
  );
  L.push("");
  L.push(journeyMcTable(wh, true));
  L.push("");

  L.push("## Where Hazelnotch does worse");
  L.push("");
  const ranges = r.params.sweep.populations.map((pop) => {
    const cs = r.cells.filter((c) => c.params.population === pop);
    const r0 = cs.map((c) => c.policies.hazelnotch.upfrontShare.round0);
    const rm = cs.map((c) => c.policies.hazelnotch.upfrontShare.roundMid);
    return `${pop}: round 0 ${pct(Math.min(...r0))}-${pct(Math.max(...r0))}, round n/2 ${pct(Math.min(...rm))}-${pct(Math.max(...rm))}`;
  });
  L.push(
    `- **Upfront share vs naive: worse in every cell, by construction.** Naive pays 100% of the pot up front. Hazelnotch's upfront share across the main sweep (${ranges.join("; ")}). That is the price of the protection.`,
  );
  if (flags.vsNaive.length === 0) {
    L.push(
      `- **Losses vs naive:** in none of the ${allCells.length} cells (main sweep and sensitivity) is Hazelnotch's mean loss, p95 loss, or share of circles with any honest loss higher than naive's.`,
    );
  } else {
    L.push(
      `- **Losses vs naive: ${flags.vsNaive.length} metric/cell combinations where Hazelnotch is worse** (main sweep: ${mainFlags.vsNaive.length}). Listed below.`,
    );
  }
  const weak = allCells
    .filter((c) => c.policies.naive.honestLossPer100.mean > 0)
    .map((c) => ({ c, ratio: c.policies.hazelnotch.honestLossPer100.mean / c.policies.naive.honestLossPer100.mean }))
    .filter((x) => x.ratio >= 0.75)
    .sort((a, b) => b.ratio - a.ratio);
  const weakKappa = weak.filter((x) => x.c.params.kappa < 1 && x.c.params.pWalk > 0).length;
  const weakHardship = weak.filter((x) => x.c.params.pWalk === 0).length;
  L.push(
    `- **Where Hazelnotch barely helps:** in ${weak.length} of ${allCells.length} cells Hazelnotch's mean loss is at least 75% of naive's: ${weakKappa} are cells with walkers where members value their credit below face value (kappa < 1), ${weakHardship} have no walkers at all (p_walk = 0, hardship only), ${weak.length - weakKappa - weakHardship} other. Listed below.`,
  );
  L.push(
    `- **Losses vs full collateral:** Hazelnotch's mean loss is higher than full collateral's in ${flags.vsCollateralLoss.length} of ${allCells.length} cells (main sweep: ${mainFlags.vsCollateralLoss.length} of ${r.cells.length}; every seasoned and mix cell). Full collateral is the zero-risk baseline; Hazelnotch deliberately takes bounded, unsecured exposure equal to members' earned credit plus vouches, and that exposure is where its losses come from.`,
  );
  const upGroups = new Map<string, { label: string; n: number; gaps: number[] }>();
  for (const f of flags.vsCollateralUpfront) {
    const p = f.cell.params;
    const label = `${p.population}, n=${p.n}, p_shock=${p.pShock}${p.kappa !== 1 ? `, kappa=${p.kappa}` : ""}${p.historySignal ? ", history signal" : ""}: ${f.metric}`;
    const g = upGroups.get(label) ?? { label, n: 0, gaps: [] };
    g.n++;
    g.gaps.push(f.other - f.hazelnotch);
    upGroups.set(label, g);
  }
  const upPops = [...new Set(flags.vsCollateralUpfront.map((f) => f.cell.params.population))];
  L.push(
    `- **Upfront share vs full collateral:** Hazelnotch pays less up front than full collateral in ${flags.vsCollateralUpfront.length} cell/round combinations (main sweep: ${mainFlags.vsCollateralUpfront.length}), all in the ${upPops.join(", ") || "-"} population: with no credit, Hazelnotch is full collateral minus the ${proto.feeBps / 100}% fee.`,
  );
  L.push("");
  if (flags.vsNaive.length > 0) {
    L.push("Cells where Hazelnotch is worse than naive on a loss metric:");
    L.push("");
    L.push(flagRows(flags.vsNaive));
    L.push("");
  }
  if (weak.length > 0) {
    L.push("Cells where Hazelnotch's mean loss is at least 75% of naive's:");
    L.push("");
    L.push(
      table(
        ["Cell", "Naive mean", "Hazelnotch mean", "Hazelnotch / naive", "Hazelnotch walks/circle"],
        weak.map((x) => [
          describe(x.c.params),
          f2(x.c.policies.naive.honestLossPer100.mean),
          f2(x.c.policies.hazelnotch.honestLossPer100.mean),
          pct(x.ratio, 0),
          x.c.policies.hazelnotch.perCircle.walks.toFixed(3),
        ]),
        ["l", "r", "r", "r", "r"],
      ),
    );
    L.push("");
  }
  if (upGroups.size > 0) {
    L.push("Where Hazelnotch pays less up front than full collateral (p_walk values collapsed; gap in percentage points of the pot):");
    L.push("");
    L.push(
      table(
        ["Cells", "Count", "Gap, min-max"],
        [...upGroups.values()].map((g) => [
          g.label,
          String(g.n),
          `${(100 * Math.min(...g.gaps)).toFixed(2)}-${(100 * Math.max(...g.gaps)).toFixed(2)} pp`,
        ]),
        ["l", "r", "r"],
      ),
    );
    L.push("");
  }

  L.push("## Full main sweep");
  L.push("");
  L.push(
    `kappa = ${r.params.sweep.kappa}, history signal ${r.params.sweep.historySignal ? "on" : "off"}, c = ${r.params.sweep.c}. Losses per $100 contributed by honest members; "any loss" = share of circles with an honest member below zero. Upfront columns show full collateral / Hazelnotch (naive is always 100%). Everything else (CIs, member-level tails, reserve and vouch flows, walk and hardship counts) is in sim.json.`,
  );
  L.push("");
  L.push(fullSweepTable(r.cells));
  L.push("");

  L.push("## Reproduce");
  L.push("");
  L.push("```");
  L.push(r.meta.command);
  L.push("```");
  L.push("");
  L.push(
    `${r.meta.reproducibility} Model code: \`sim/model.ts\` (circle mechanics), \`sim/config.ts\` (every parameter), \`sim/selfcheck.ts\` (hand-worked cases), \`sim/run.ts\` (sweep).`,
  );
  L.push("");
  return L.join("\n");
}
