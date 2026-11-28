import 'server-only';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createKeyPairSignerFromBytes, type Address } from '@solana/kit';
import {
  configPda,
  connect,
  creditLine,
  availableCredit,
  fetchAllMaybeMember,
  fetchAllMaybeSeat,
  fetchConfig,
  fetchMaybeCircle,
  memberPda,
  seatPda,
  CircleStatus,
  SeatStatus,
  readName,
} from '@hazelnotch/sdk';
import { bots, newcomer, type EngineEnv } from '@hazelnotch/engine';
import { deployment } from './deployment';

const RPC = process.env.RPC_URL ?? 'https://rpc.magicblock.app/devnet';
const WS = process.env.WS_URL ?? 'wss://rpc.magicblock.app/devnet';

let cached: Promise<EngineEnv> | null = null;

function localKey(file: string): string | null {
  const p = join(process.cwd(), '..', '..', 'keys', file);
  return existsSync(p) ? readFileSync(p, 'utf8').trim() : null;
}

export function engineEnv(): Promise<EngineEnv> {
  cached ??= (async () => {
    const adminJson = process.env.ADMIN_KEY ?? localKey('admin.json');
    const seedHex = process.env.BOT_SEED ?? localKey('bot-seed.hex');
    if (!adminJson || !seedHex) throw new Error('demo keys are not configured');
    return {
      conn: connect(RPC, WS),
      admin: await createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(adminJson))),
      botSeed: new Uint8Array(Buffer.from(seedHex, 'hex')),
      mint: deployment.testUsdMint,
    };
  })();
  return cached;
}

const big = (_: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v);
export function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data, big), {
    ...init,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(init?.headers ?? {}) },
  });
}

/** Everything a page needs to draw one circle, in one round trip. */
export async function circleSnapshot(circle: Address) {
  const env = await engineEnv();
  const rpc = env.conn.rpc;
  const [c, cfg] = await Promise.all([fetchMaybeCircle(rpc, circle), fetchConfig(rpc, await configPda())]);
  if (!c.exists) return null;
  const d = c.data;
  const wallets = d.members.slice(0, d.joined) as Address[];
  const [seats, records] = await Promise.all([
    fetchAllMaybeSeat(rpc, await Promise.all(wallets.map((w) => seatPda(circle, w)))),
    fetchAllMaybeMember(rpc, await Promise.all(wallets.map((w) => memberPda(w)))),
  ]);
  const numbers = {
    feeBps: cfg.data.feeBps,
    creditRatioBps: cfg.data.creditRatioBps,
    defaultPenaltyBps: cfg.data.defaultPenaltyBps,
    creditCap: cfg.data.creditCap,
  };
  const now = Math.floor(Date.now() / 1000);
  const names = { ...(await botNames()), [(await newcomer(env, d.id)).address]: 'Lucía' };
  return {
    address: circle,
    name: readName(d.name),
    status: CircleStatus[d.status],
    round: d.round,
    size: d.size,
    joined: d.joined,
    contribution: d.contribution,
    periodSecs: Number(d.periodSecs),
    roundDeadline: Number(d.roundDeadline),
    graceSecs: Number(cfg.data.graceSecs),
    now,
    host: d.host,
    mint: d.mint,
    vault: d.vault,
    reserve: d.reserve,
    paidOutTotal: d.paidOutTotal,
    coveredTotal: d.coveredTotal,
    shortfallTotal: d.shortfallTotal,
    defaults: d.defaults,
    vouchTotal: d.vouchTotal,
    roundCollected: d.roundCollected,
    order: (d.order.slice(0, d.size) as Address[]).filter((a) => a !== '11111111111111111111111111111111'),
    feeBps: cfg.data.feeBps,
    members: wallets.map((w, i) => {
      const s = seats[i].exists ? seats[i].data : null;
      const r = records[i].exists ? records[i].data : null;
      const line = r ? creditLine(r.paidOnTime, r.defaultedAmount, numbers) : 0n;
      return {
        wallet: w,
        name: names[w] ?? null,
        seat: s && {
          turn: s.turn,
          status: SeatStatus[s.status],
          defaulted: s.defaulted,
          paidMask: s.paidMask,
          lateMask: s.lateMask,
          missedMask: s.missedMask,
          holdback: s.holdback,
          creditUsed: s.creditUsed,
          vouchIn: s.vouchIn,
          vouchUsed: s.vouchUsed,
          pot: s.pot,
          received: s.received,
          paidTotal: s.paidTotal,
          notch: s.notch,
        },
        record: r && {
          circlesCompleted: r.circlesCompleted,
          turnsKept: r.turnsKept,
          defaults: r.defaults,
          paidOnTime: r.paidOnTime,
          notches: r.notches,
          creditInUse: r.creditInUse,
        },
        creditLine: line,
        creditAvailable: r ? availableCredit(line, r.creditInUse) : 0n,
      };
    }),
  };
}

let namesCache: Promise<Record<string, string>> | null = null;
/** Display names for the demo's resident members. */
export function botNames(): Promise<Record<string, string>> {
  namesCache ??= (async () => {
    const b = await bots(await engineEnv());
    const pretty: Record<string, string> = { ada: 'Ada', kofi: 'Kofi', chidi: 'Chidi', lucia: 'Lena', bo: 'Bo' };
    return Object.fromEntries(Object.entries(b).map(([k, v]) => [v.address, pretty[k] ?? k]));
  })();
  return namesCache;
}

export type CircleSnapshot = NonNullable<Awaited<ReturnType<typeof circleSnapshot>>>;
