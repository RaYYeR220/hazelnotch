/**
 * Hand-worked circles with known answers. The sweep refuses to run if any of
 * these disagree with the model.
 */

import {
  type CellParams,
  type MemberTrace,
  type Policy,
  emptyCircle,
  newOutcome,
  runCircle,
} from "./model.ts";
import { PROTOCOL } from "./config.ts";

interface Case {
  name: string;
  expected: string;
  got: string;
  pass: boolean;
}

const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;

function cell(pWalk: number, kappa: number): CellParams {
  return { population: "first", n: 4, c: 50, pWalk, pShock: 0, kappa, historySignal: false };
}

function run(policy: Policy, setup: (c: ReturnType<typeof emptyCircle>) => void, cp: CellParams) {
  const cir = emptyCircle(cp.n, cp.c);
  setup(cir);
  const o = newOutcome();
  const trace: MemberTrace[] = [];
  runCircle(policy, cir, cp, PROTOCOL, o, undefined, trace);
  return { o, trace };
}

export function selfCheck(): { passed: boolean; cases: Case[] } {
  const cases: Case[] = [];
  const add = (name: string, expected: string, got: string, pass: boolean) =>
    cases.push({ name, expected, got, pass });

  // n = 4, c = 50. Member 0 is opportunistic and will walk if it pays.
  const walker = (cir: ReturnType<typeof emptyCircle>) => {
    cir.opportunistic[0] = 1;
    cir.walkU[0] = 0;
  };

  {
    const { o, trace } = run("naive", walker, cell(1, 1));
    add(
      "naive: round-0 recipient walks with the full pot",
      "walks=1, member 0 net +150, honest loss 150",
      `walks=${o.walks}, net0=${trace[0].net.toFixed(2)}, loss=${o.honestLoss.toFixed(2)}`,
      o.walks === 1 && near(trace[0].net, 150) && near(o.honestLoss, 150) && o.conservationError < 1e-9,
    );
  }
  {
    const { o, trace } = run("collateral", walker, cell(1, 1));
    add(
      "full collateral: walking never pays, nobody loses",
      "walks=0, upfront 50 at round 0, honest loss 0",
      `walks=${o.walks}, upfront0=${trace[0].upfront.toFixed(2)}, loss=${o.honestLoss.toFixed(2)}`,
      o.walks === 0 && near(trace[0].upfront, 50) && o.honestLoss === 0,
    );
  }
  {
    const { o, trace } = run("hazelnotch", walker, cell(1, 1));
    add(
      "hazelnotch, L=0: same as collateral minus the 1% fee; fees come back at close",
      "walks=0, upfront 48 at round 0, honest loss 0",
      `walks=${o.walks}, upfront0=${trace[0].upfront.toFixed(2)}, loss=${o.honestLoss.toFixed(4)}`,
      o.walks === 0 && near(trace[0].upfront, 48) && o.honestLoss === 0 && o.conservationError < 1e-9,
    );
  }
  {
    // L = 100 for member 0, kappa = 1: gain 148 - 50 = 98 < 100, stays.
    const { o, trace } = run(
      "hazelnotch",
      (cir) => {
        walker(cir);
        cir.L[0] = 100;
      },
      cell(1, 1),
    );
    add(
      "hazelnotch, L=100, kappa=1: credit is worth more than walking",
      "walks=0, upfront 148, holdback 50",
      `walks=${o.walks}, upfront0=${trace[0].upfront.toFixed(2)}, hold0=${trace[0].holdback.toFixed(2)}`,
      o.walks === 0 && near(trace[0].upfront, 148) && near(trace[0].holdback, 50),
    );
  }
  {
    // Same with kappa = 0: walks. Holdback 50 covers round 1; reserve (2 + 2) covers part
    // of round 2; the rest is short. Hand-worked honest loss = 98.
    const { o, trace } = run(
      "hazelnotch",
      (cir) => {
        walker(cir);
        cir.L[0] = 100;
      },
      cell(1, 0),
    );
    add(
      "hazelnotch, L=100, kappa=0: walk loses at most L, net of the reserve",
      "walks=1, walker net +98, honest loss 98 (naive: 150)",
      `walks=${o.walks}, net0=${trace[0].net.toFixed(4)}, loss=${o.honestLoss.toFixed(4)}`,
      o.walks === 1 && near(trace[0].net, 98) && near(o.honestLoss, 98, 1e-6) && o.conservationError < 1e-9,
    );
  }
  {
    // Vouch of 100 for member 0 (L = 0) posted by member 3, kappa = 1. Walking pays
    // (gain 98 > 0). The voucher's cash covers rounds 2-3; reserve then repays some of it.
    const { o, trace } = run(
      "hazelnotch",
      (cir) => {
        walker(cir);
        cir.V[0] = 100;
        cir.voucher[0] = 3;
      },
      cell(1, 1),
    );
    add(
      "hazelnotch, vouch 100, L=0: the voucher carries the risk",
      "walks=1, vouch drawn 100, shortfall 0, honest loss 98 (voucher 100 + fees 6 - reserve 8)",
      `walks=${o.walks}, vouchDrawn=${o.vouchDrawn.toFixed(2)}, uncovered=${o.uncovered.toFixed(2)}, loss=${o.honestLoss.toFixed(4)}, net3=${trace[3].net.toFixed(4)}`,
      o.walks === 1 && near(o.vouchDrawn, 100) && near(o.uncovered, 0) && near(o.honestLoss, 98) && o.conservationError < 1e-9,
    );
  }
  {
    // Member 2 (slot 2) hits hardship at round 1, before their turn. Slot 2 is cancelled;
    // its pot (150) makes the two short recipients whole and refunds member 2's 50.
    const { o, trace } = run(
      "naive",
      (cir) => {
        cir.shockRound[2] = 1;
      },
      cell(0, 1),
    );
    add(
      "naive: leaving before your turn is settled at par from the cancelled pot",
      "cancelled 1, all nets 0, honest loss 0",
      `cancelled=${o.cancelledSlots}, nets=${trace.map((t) => t.net.toFixed(2)).join("/")}, loss=${o.honestLoss.toFixed(2)}`,
      o.cancelledSlots === 1 && trace.every((t) => near(t.net, 0)) && o.honestLoss === 0,
    );
  }
  {
    // Hardship right after payout under naive: member 0 stops at round 2 having received 200.
    const { o } = run(
      "naive",
      (cir) => {
        cir.shockRound[0] = 2;
      },
      cell(0, 1),
    );
    add(
      "naive: hardship after payout leaves two rounds short",
      "honest loss 100",
      `loss=${o.honestLoss.toFixed(2)}`,
      near(o.honestLoss, 100) && o.shocksAfterPayout === 1,
    );
  }
  {
    const { o } = run(
      "collateral",
      (cir) => {
        cir.shockRound[0] = 2;
      },
      cell(0, 1),
    );
    add(
      "collateral: same hardship is fully covered by escrow",
      "honest loss 0, uncovered 0",
      `loss=${o.honestLoss.toFixed(2)}, uncovered=${o.uncovered.toFixed(2)}`,
      o.honestLoss === 0 && near(o.uncovered, 0),
    );
  }
  return { passed: cases.every((c) => c.pass), cases };
}
