// Every figure quoted in the README comes from a results file. This script
// reads them and rewrites the block between the numbers markers, so nothing
// in the docs is typed by hand.
import { readFileSync, writeFileSync } from 'node:fs';

const sim = JSON.parse(readFileSync('results/sim.json', 'utf8'));
const e2e = JSON.parse(readFileSync('results/e2e-devnet.json', 'utf8'));
const dep = JSON.parse(readFileSync('deployments/devnet.json', 'utf8'));

const HEADLINE = 'seasoned|n=8|c=50|pWalk=0.1|pShock=0.02|kappa=1|hist=0';
const cell = sim.cells.find((c: { key: string }) => c.key === HEADLINE);
if (!cell) throw new Error('headline cell missing');
const p = cell.policies;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const usd = (x: number) => `$${x.toFixed(2)}`;
const naive = p.naive.honestLossPer100.mean;
const ours = p.hazelnotch.honestLossPer100.mean;
const cut = 1 - ours / naive;
const upOurs = p.hazelnotch.upfrontShare.round0;
const upColl = p.collateral.upfrontShare.round0;
const dollars = (s: string) => `$${(Number(BigInt(s)) / 1e6).toFixed(0)}`;

const numbers = {
  headlineCell: HEADLINE,
  honestLossPer100: { naive, hazelnotch: ours, collateral: p.collateral.honestLossPer100.mean },
  lossCut: cut,
  firstTurnUpfront: { naive: p.naive.upfrontShare.round0, hazelnotch: upOurs, collateral: upColl },
  upfrontMultipleVsCollateral: upOurs / upColl,
  circlesPerCell: cell.circles,
  e2e: {
    circle: e2e.circle,
    seconds: e2e.seconds,
    transactions: e2e.transactions.length,
    covered: e2e.covered,
    shortfall: e2e.shortfall,
    defaults: e2e.defaults,
  },
};
writeFileSync('results/numbers.json', JSON.stringify(numbers, null, 2) + '\n');
writeFileSync('apps/web/src/lib/numbers.json', JSON.stringify(numbers, null, 2) + '\n');

const block = `<!-- numbers:start -->
| | Plain circle | Full collateral | **Hazelnotch** |
|---|---|---|---|
| Honest members lose, per $100 put in | ${usd(naive)} | ${usd(p.collateral.honestLossPer100.mean)} | **${usd(ours)}** (${pct(cut)} less than a plain circle) |
| First-turn taker gets up front | ${pct(p.naive.upfrontShare.round0)} | ${pct(upColl)} | **${pct(upOurs)}** (${(upOurs / upColl).toFixed(1)}× full collateral) |
| Circles where any honest member lost money | ${pct(p.naive.shareCirclesAnyHonestLoss)} | ${pct(p.collateral.shareCirclesAnyHonestLoss)} | ${pct(p.hazelnotch.shareCirclesAnyHonestLoss)} |

Modeled: ${cell.circles.toLocaleString('en-US')} simulated circles of 8 × $50, members with 0–3 past circles, 10% opportunistic walkers, 2% hardship per round ([assumptions and every other cell](results/sim-summary.md)).

Live: a full five-seat demo circle on devnet ([\`${e2e.circle.slice(0, 8)}…\`](https://explorer.solana.com/address/${e2e.circle}?cluster=devnet)) ran end to end in ${e2e.seconds} s and ${e2e.transactions.length} transactions; a member walked after taking the pot; their next turn was paid from their own holdback, the ${dollars(e2e.covered)} after that came out of their friend's vouch, and honest members were short **${dollars(e2e.shortfall)}** ([results/e2e-devnet.json](results/e2e-devnet.json)).
<!-- numbers:end -->`;

const readme = readFileSync('README.md', 'utf8');
const out = readme.replace(/<!-- numbers:start -->[\s\S]*<!-- numbers:end -->/, block);
writeFileSync('README.md', out);
console.log('numbers rendered', { cut: pct(cut), upOurs: pct(upOurs), program: dep.program });
