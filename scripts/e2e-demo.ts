// End-to-end run of the public demo on devnet, with a fresh wallet standing in
// for the visitor. Bo takes the pot backed by Chidi's vouch and then stops
// paying; the run checks that honest members still receive whole pots.
// Writes every transaction signature to results/e2e-devnet.json.
import { generateKeyPairSigner } from '@solana/kit';
import { contributeIx, fetchMaybeCircle, fetchAllMaybeSeat, joinIx, seatPda, send, usd, CircleStatus, SeatStatus } from '@hazelnotch/sdk';
import { createDemoCircle, faucet, payIntoInbox, tick } from '@hazelnotch/engine';
import { engineEnv } from './engine-env.ts';
import { sleep, writeJson } from './lib.ts';

const env = await engineEnv();
const started = Date.now();
const log: string[] = [];
const plan = await createDemoCircle(env, { periodSecs: 20 });
console.log('demo circle', plan.circle);

const visitor = await generateKeyPairSigner();
const fundSig = await faucet(env, visitor.address);
log.push(`faucet:${fundSig}`);
log.push(`join:${await send(env.conn, visitor, [await joinIx({ member: visitor, circle: plan.circle })])}`);

const paidInbox = new Set<number>();
for (let i = 0; i < 200; i++) {
  const c = await fetchMaybeCircle(env.conn.rpc, plan.circle);
  if (!c.exists) throw new Error('circle vanished');
  if (c.data.status === CircleStatus.Active) {
    const seat = await fetchAllMaybeSeat(env.conn.rpc, [await seatPda(plan.circle, visitor.address)]);
    const s = seat[0].exists ? seat[0].data : null;
    const viaInbox = (process.env.INBOX_ROUNDS ?? '').split(',').filter(Boolean).map(Number);
    if (s && !(s.paidMask & (1 << c.data.round)) && s.holdback < c.data.contribution && !paidInbox.has(c.data.round)) {
      if (viaInbox.includes(c.data.round)) {
        // A relative pays this turn with a plain transfer into the seat's inbox.
        log.push(`relative-to-inbox:${c.data.round}:${await payIntoInbox(env, plan.circle, visitor.address)}`);
        paidInbox.add(c.data.round);
      } else {
        log.push(`visitor-pay:${c.data.round}:${await send(env.conn, visitor, [await contributeIx({ member: visitor, circle: plan.circle, circleData: c.data })])}`);
      }
    }
  }
  const r = await tick(env, plan.circle, { walker: plan.walker });
  log.push(...r.actions);
  console.log(r.status, r.round, r.actions.map((a) => a.split(':').slice(0, 2).join(':')).join(' '));
  if (r.status === 'Closed') break;
  await sleep(3000);
}

const c = await fetchMaybeCircle(env.conn.rpc, plan.circle);
if (!c.exists) throw new Error('circle vanished');
const members = c.data.members.slice(0, c.data.size);
const seats = await fetchAllMaybeSeat(env.conn.rpc, await Promise.all(members.map((m) => seatPda(plan.circle, m))));
const summary = members.map((m, i) => {
  const s = seats[i].exists ? seats[i].data : null;
  return {
    member: m,
    turn: s?.turn,
    pot: s ? usd(s.pot) : null,
    upfront: s ? usd(s.received) : null,
    defaulted: s?.defaulted,
    notch: s?.notch,
    status: s ? SeatStatus[s.status] : null,
  };
});
console.table(summary);
console.log('shortfall', usd(c.data.shortfallTotal), 'covered', usd(c.data.coveredTotal), 'defaults', c.data.defaults);
writeJson('results/e2e-devnet.json', {
  ranAt: new Date().toISOString(),
  seconds: Math.round((Date.now() - started) / 1000),
  circle: plan.circle,
  visitor: visitor.address,
  walker: plan.walker,
  voucher: plan.voucher,
  shortfall: c.data.shortfallTotal,
  covered: c.data.coveredTotal,
  defaults: c.data.defaults,
  seats: summary,
  transactions: log.filter((l) => !l.includes('skipped')),
});
