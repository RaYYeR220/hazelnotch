// Runs demo circles on devnet. Everything here is permissionless on-chain:
// the crank, the seals and the vouch releases could be sent by anyone. The
// only privileged key is the test-dollar mint authority used by the faucet.

import { createHash } from 'node:crypto';
import {
  address,
  getBase58Decoder,
  getBase64Encoder,
  type Base58EncodedBytes,
  createKeyPairSignerFromBytes,
  createKeyPairSignerFromPrivateKeyBytes,
  type Address,
  type Instruction,
  type KeyPairSigner,
} from '@solana/kit';
import { getTransferSolInstruction } from '@solana-program/system';
import {
  getCreateAssociatedTokenIdempotentInstruction,
  getMintToCheckedInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token';
import {
  closeRoundIx,
  configPda,
  PROGRAM_ID,
  createInboxIx,
  inboxAddress,
  payFromInboxIx,
  contributeIx,
  createCircleIx,
  fetchAllMaybeMember,
  fetchAllMaybeSeat,
  fetchConfig,
  fetchMaybeCircle,
  joinIx,
  memberPda,
  releaseVouchIx,
  sealSeatIx,
  writeNotchIx,
  notchPda,
  seatPda,
  send,
  startCircleIx,
  tokenAccount,
  vouchIx,
  vouchPda,
  fetchAllMaybeVouch,
  getCircleDecoder,
  getCircleDiscriminatorBytes,
  CircleStatus,
  SeatStatus,
  VouchStatus,
  type Circle,
  type Connection,
} from '@hazelnotch/sdk';

export const USD = 1_000_000n;

export type EngineEnv = {
  conn: Connection;
  /** Pays fees and rent for bots, and is the test-dollar mint authority. */
  admin: KeyPairSigner;
  /** 32-byte secret that bot keys are derived from. */
  botSeed: Uint8Array;
  mint: Address;
};

export const BOT_NAMES = ['ada', 'kofi', 'chidi', 'lucia', 'bo', 'kin'] as const;
export type BotName = (typeof BOT_NAMES)[number];

export async function bot(env: EngineEnv, name: BotName): Promise<KeyPairSigner> {
  const sk = createHash('sha256').update(env.botSeed).update(`hazelnotch-bot:${name}`).digest();
  return createKeyPairSignerFromPrivateKeyBytes(new Uint8Array(sk));
}

export async function bots(env: EngineEnv): Promise<Record<BotName, KeyPairSigner>> {
  const out = {} as Record<BotName, KeyPairSigner>;
  for (const n of BOT_NAMES) out[n] = await bot(env, n);
  return out;
}

export async function signerFromJson(json: string): Promise<KeyPairSigner> {
  return createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(json)));
}

async function tokenBalance(env: EngineEnv, owner: Address): Promise<bigint> {
  const ata = await tokenAccount(owner, env.mint, TOKEN_PROGRAM_ADDRESS);
  try {
    const { value } = await env.conn.rpc.getTokenAccountBalance(ata).send();
    return BigInt(value.amount);
  } catch {
    return 0n;
  }
}

/** Instructions that top a wallet up with devnet SOL and test dollars. */
export async function fundIxs(env: EngineEnv, owner: Address, lamports: bigint, dollars: bigint): Promise<Instruction[]> {
  const ata = await tokenAccount(owner, env.mint, TOKEN_PROGRAM_ADDRESS);
  const ixs: Instruction[] = [];
  if (lamports > 0n) ixs.push(getTransferSolInstruction({ source: env.admin, destination: owner, amount: lamports }));
  ixs.push(
    getCreateAssociatedTokenIdempotentInstruction({ payer: env.admin, ata, owner, mint: env.mint, tokenProgram: TOKEN_PROGRAM_ADDRESS }),
  );
  if (dollars > 0n)
    ixs.push(getMintToCheckedInstruction({ mint: env.mint, token: ata, mintAuthority: env.admin, amount: dollars, decimals: 6 }));
  return ixs;
}

/** Faucet for a visitor's in-browser wallet: enough SOL for a few seats and test dollars for a full circle. */
export async function faucet(env: EngineEnv, owner: Address) {
  const { value } = await env.conn.rpc.getBalance(owner).send();
  const lamports = value < 15_000_000n ? 25_000_000n - value : 0n;
  const dollars = (await tokenBalance(env, owner)) < 1_000n * USD ? 1_200n * USD : 0n;
  if (lamports === 0n && dollars === 0n) return null;
  return send(env.conn, env.admin, await fundIxs(env, owner, lamports, dollars));
}

export async function ensureBots(env: EngineEnv) {
  const b = await bots(env);
  const ixs: Instruction[] = [];
  for (const k of Object.values(b)) {
    const { value } = await env.conn.rpc.getBalance(k.address).send();
    const lamports = value < 60_000_000n ? 100_000_000n - value : 0n;
    const dollars = (await tokenBalance(env, k.address)) < 3_000n * USD ? 10_000n * USD : 0n;
    if (lamports > 0n || dollars > 0n) ixs.push(...(await fundIxs(env, k.address, lamports, dollars)));
  }
  if (ixs.length) await send(env.conn, env.admin, ixs);
  return b;
}

export type DemoPlan = {
  circle: Address;
  host: Address;
  walker: Address;
  voucher: Address;
  newcomer: Address;
};

/** A brand-new member for one demo circle, derived from the circle id. */
export async function newcomer(env: EngineEnv, circleId: bigint): Promise<KeyPairSigner> {
  const sk = createHash('sha256').update(env.botSeed).update(`hazelnotch-newcomer:${circleId}`).digest();
  return createKeyPairSignerFromPrivateKeyBytes(new Uint8Array(sk));
}

/**
 * A five-seat demo circle: two members with long histories (whose credit is
 * capped, so part of their early pots is still held back), a brand-new member,
 * a member whose seat is backed by a friend's vouch (and who will walk after
 * taking the pot), and one open seat for the visitor.
 */
export async function createDemoCircle(env: EngineEnv, opts: { periodSecs?: number; contribution?: bigint } = {}): Promise<DemoPlan> {
  const b = await ensureBots(env);
  const id = BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
  const contribution = opts.contribution ?? 200n * USD;
  const fresh = await newcomer(env, id);
  await send(env.conn, env.admin, await fundIxs(env, fresh.address, 20_000_000n, 5n * contribution));
  const { ix, circle } = await createCircleIx({
    host: b.ada,
    mint: env.mint,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
    id,
    name: 'Demo circle',
    contribution,
    size: 5,
    periodSecs: opts.periodSecs ?? 20,
  });
  await send(env.conn, b.ada, [ix]);
  for (const m of [b.ada, b.kofi, b.bo, fresh]) {
    await send(env.conn, m, [await joinIx({ member: m, circle })]);
  }
  const c = await fetchMaybeCircle(env.conn.rpc, circle);
  if (!c.exists) throw new Error('circle missing after create');
  await send(env.conn, b.chidi, [
    await vouchIx({ voucher: b.chidi, circle, circleData: c.data, vouchee: b.bo.address, amount: 2n * contribution }),
  ]);
  return { circle, host: b.ada.address, walker: b.bo.address, voucher: b.chidi.address, newcomer: fresh.address };
}

export type TickResult = { actions: string[]; status: string; round: number };

/**
 * Advance a circle as far as the rules allow right now: start it when full,
 * pay bot turns, close rounds, seal seats, release vouches. `walker` stops
 * paying once it has taken the pot. Safe to call from many viewers at once:
 * duplicate sends fail on-chain and are ignored.
 */
export async function tick(env: EngineEnv, circle: Address, opts: { walker?: Address } = {}): Promise<TickResult> {
  const actions: string[] = [];
  const b = await bots(env);
  const byAddr = new Map<string, KeyPairSigner>(Object.values(b).map((k) => [k.address, k]));
  const maybe = await fetchMaybeCircle(env.conn.rpc, circle);
  if (!maybe.exists) throw new Error('no such circle');
  let c: Circle = maybe.data;
  const fresh = await newcomer(env, c.id);
  byAddr.set(fresh.address, fresh);
  const now = BigInt(Math.floor(Date.now() / 1000));

  const attempt = async (label: string, fn: () => Promise<unknown>) => {
    try {
      const sig = await fn();
      actions.push(typeof sig === 'string' ? `${label}:${sig}` : label);
      return true;
    } catch (e) {
      actions.push(`${label}: skipped (${String((e as Error).message ?? e).slice(0, 80)})`);
      return false;
    }
  };

  const stage = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      actions.push(`${name}: skipped (${String((e as Error).message ?? e).slice(0, 80)})`);
    }
  };

  await stage('start', async () => {
  if (c.status === CircleStatus.Forming && c.joined === c.size) {
    await attempt('start', async () => send(env.conn, env.admin, [await startCircleIx({ caller: env.admin, circle, circleData: c })]));
    const started = await fetchMaybeCircle(env.conn.rpc, circle);
    if (started.exists) c = started.data;
  }
  });

  await stage('round', async () => {
  if (c.status === CircleStatus.Active) {
    const members = c.members.slice(0, c.size) as Address[];
    const seats = await fetchAllMaybeSeat(env.conn.rpc, await Promise.all(members.map((m) => seatPda(circle, m))));
    const bit = 1 << c.round;
    // Turns waiting in a seat's inbox are credited first: anyone may crank this.
    for (let i = 0; i < members.length; i++) {
      const s = seats[i];
      if (!s.exists) continue;
      const seat = s.data;
      if (seat.paidMask & bit || seat.holdback >= c.contribution || seat.status === SeatStatus.Defaulted) continue;
      const inbox = await inboxAddress(circle, members[i], c.mint, c.tokenProgram);
      let held = 0n;
      try {
        const { value } = await env.conn.rpc.getTokenAccountBalance(inbox).send();
        held = BigInt(value.amount);
      } catch {
        continue;
      }
      if (held < c.contribution) continue;
      await attempt(`inbox:${members[i].slice(0, 4)}`, async () =>
        send(env.conn, env.admin, [await payFromInboxIx({ cranker: env.admin, circle, member: members[i], circleData: c })]),
      );
    }
    const afterInbox = await fetchAllMaybeSeat(env.conn.rpc, await Promise.all(members.map((m) => seatPda(circle, m))));
    for (let i = 0; i < members.length; i++) {
      const s = afterInbox[i];
      const k = byAddr.get(members[i]);
      if (!k || !s.exists) continue;
      const seat = s.data;
      if (seat.paidMask & bit) continue;
      if (seat.holdback >= c.contribution) continue;
      if (seat.status === SeatStatus.Defaulted) continue;
      if (opts.walker && members[i] === opts.walker && seat.status === SeatStatus.Received) continue;
      await attempt(`pay:${members[i].slice(0, 4)}`, async () => send(env.conn, env.admin, [await contributeIx({ member: k, circle, circleData: c })]));
    }
    // Close once nobody honest is still inside the window.
    const fresh = await fetchAllMaybeSeat(env.conn.rpc, await Promise.all(members.map((m) => seatPda(circle, m))));
    const blocking = fresh.some(
      (s) => s.exists && !(s.data.paidMask & bit) && s.data.holdback < c.contribution && s.data.status !== SeatStatus.Defaulted,
    );
    const config = await fetchConfig(env.conn.rpc, await configPda());
    const pastGrace = now > c.roundDeadline + config.data.graceSecs;
    if (!blocking || pastGrace) {
      await attempt(`close:${c.round}`, async () => send(env.conn, env.admin, [await closeRoundIx({ cranker: env.admin, circle, circleData: c })]));
    }
    const again = await fetchMaybeCircle(env.conn.rpc, circle);
    if (again.exists) c = again.data;
  }
  });

  await stage('settle', async () => {
  if (c.status === CircleStatus.Settling || c.status === CircleStatus.Closed) {
    const config = (await fetchConfig(env.conn.rpc, await configPda())).data;
    const members = c.members.slice(0, c.size) as Address[];
    const seats = await fetchAllMaybeSeat(env.conn.rpc, await Promise.all(members.map((m) => seatPda(circle, m))));
    if (c.status === CircleStatus.Settling) {
      for (let i = 0; i < members.length; i++) {
        const s = seats[i];
        if (!s.exists || s.data.status === SeatStatus.Sealed) continue;
        await attempt(`seal:${members[i].slice(0, 4)}`, async () =>
          send(env.conn, env.admin, [await sealSeatIx({ payer: env.admin, circle, circleData: c, member: members[i] })]),
        );
      }
    }
    // Notches are written separately so a slow or failing attestation never holds money.
    const sealedNow = await fetchAllMaybeSeat(env.conn.rpc, await Promise.all(members.map((m) => seatPda(circle, m))));
    for (let i = 0; i < members.length; i++) {
      const st = sealedNow[i];
      if (!st.exists || st.data.status !== SeatStatus.Sealed) continue;
      const notch = await notchPda(config.sasCredential, config.sasSchema, await seatPda(circle, members[i]));
      const { value } = await env.conn.rpc.getAccountInfo(notch, { encoding: 'base64' }).send();
      if (value) continue;
      await attempt(`notch:${members[i].slice(0, 4)}`, async () =>
        send(env.conn, env.admin, [await writeNotchIx({ payer: env.admin, circle, member: members[i], config })]),
      );
    }
    const voucher = b.chidi.address;
    for (const vouchee of members) {
      const v = await fetchAllMaybeVouch(env.conn.rpc, [await vouchPda(circle, voucher, vouchee)]);
      if (v[0].exists && v[0].data.status === VouchStatus.Pledged) {
        await attempt(`release-vouch:${vouchee.slice(0, 4)}`, async () =>
          send(env.conn, env.admin, [await releaseVouchIx({ cranker: env.admin, circle, circleData: c, voucher, vouchee })]),
        );
      }
    }
    const last = await fetchMaybeCircle(env.conn.rpc, circle);
    if (last.exists) c = last.data;
  }
  });

  return { actions, status: CircleStatus[c.status], round: c.round };
}

/**
 * Someone outside the circle (a relative, a friend, a payment app) pays a
 * member's turn with a plain token transfer into the seat's inbox — no
 * program instruction, no signature from the member.
 */
export async function payIntoInbox(env: EngineEnv, circle: Address, member: Address): Promise<string> {
  const b = await ensureBots(env);
  const c = await fetchMaybeCircle(env.conn.rpc, circle);
  if (!c.exists) throw new Error('no such circle');
  const inbox = await inboxAddress(circle, member, c.data.mint, c.data.tokenProgram);
  return send(env.conn, b.kin, [
    await createInboxIx({ payer: b.kin, circle, member, circleData: c.data }),
    getTransferCheckedInstruction({
      source: await tokenAccount(b.kin.address, c.data.mint, c.data.tokenProgram),
      mint: c.data.mint,
      destination: inbox,
      authority: b.kin,
      amount: c.data.contribution,
      decimals: 6,
    }),
  ]);
}

/** Make sure a seat's inbox exists so a payment app can send to it. */
export async function ensureInbox(env: EngineEnv, circle: Address, member: Address): Promise<Address> {
  const c = await fetchMaybeCircle(env.conn.rpc, circle);
  if (!c.exists) throw new Error('no such circle');
  const inbox = await inboxAddress(circle, member, c.data.mint, c.data.tokenProgram);
  const { value } = await env.conn.rpc.getAccountInfo(inbox, { encoding: 'base64' }).send();
  if (!value) await send(env.conn, env.admin, [await createInboxIx({ payer: env.admin, circle, member, circleData: c.data })]);
  return inbox;
}

/**
 * Demo circles a visitor walked away from mid-way keep the residents' credit
 * tied up. Finish them: every step is permissionless and past its deadline, so
 * the crank just carries each one to the end (walkers covered, notches written).
 */
export async function finishStaleCircles(env: EngineEnv, opts: { budgetMs?: number; maxCircles?: number } = {}) {
  const started = Date.now();
  const budget = opts.budgetMs ?? 45_000;
  const b = await bots(env);
  const disc = getBase58Decoder().decode(getCircleDiscriminatorBytes());
  const rows = await env.conn.rpc
    .getProgramAccounts(PROGRAM_ID, {
      encoding: 'base64',
      filters: [
        { memcmp: { offset: 0n, bytes: disc as Base58EncodedBytes, encoding: 'base58' } },
        { memcmp: { offset: 8n, bytes: b.ada.address as unknown as Base58EncodedBytes, encoding: 'base58' } },
      ],
    })
    .send();
  const dec = getCircleDecoder();
  const b64 = getBase64Encoder();
  const now = BigInt(Math.floor(Date.now() / 1000));
  const stale = rows
    .map((r) => ({ address: r.pubkey, data: dec.decode(b64.encode(r.account.data[0])) }))
    .filter(
      (r) =>
        r.data.status === CircleStatus.Settling ||
        (r.data.status === CircleStatus.Active && now > r.data.roundDeadline + 60n),
    )
    .slice(0, opts.maxCircles ?? 3);
  const finished: string[] = [];
  for (const c of stale) {
    for (let i = 0; i < 8 && Date.now() - started < budget; i++) {
      const r = await tick(env, c.address, { walker: b.bo.address });
      if (r.status === 'Closed') {
        finished.push(c.address);
        break;
      }
    }
    if (Date.now() - started > budget) break;
  }
  return { found: stale.length, finished };
}

/** Credit-relevant view of several members at once. */
export async function memberRecords(env: EngineEnv, wallets: Address[]) {
  const recs = await fetchAllMaybeMember(env.conn.rpc, await Promise.all(wallets.map((w) => memberPda(w))));
  return recs.map((r, i) => ({ wallet: wallets[i], record: r.exists ? r.data : null }));
}

export { address };
