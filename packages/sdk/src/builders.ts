// Instruction builders that fill in every PDA and the remaining-account lists
// the program expects, so callers only name people and circles.

import { AccountRole, type Address, type Instruction, type ReadonlyUint8Array, type TransactionSigner } from '@solana/kit';
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS, getCreateAssociatedTokenIdempotentInstruction } from '@solana-program/token';
import {
  getCloseRoundInstruction,
  getContributeInstruction,
  getCreateCircleInstruction,
  getJoinCircleInstruction,
  getReleaseVouchInstruction,
  getSealSeatInstruction,
  getWriteNotchInstruction,
  getStartCircleInstruction,
  getVouchForInstruction,
  getPayFromInboxInstruction,
  getWithdrawInboxInstruction,
  type Circle,
  type Config,
} from './client/index.ts';
import {
  attesterPda,
  circlePda,
  configPda,
  memberPda,
  notchPda,
  SAS_PROGRAM_ID,
  seatPda,
  SYSTEM_PROGRAM_ID,
  tokenAccount,
  vouchPda,
} from './addresses.ts';

const DEFAULT = '11111111111111111111111111111111';
const isSet = (a: Address) => a !== DEFAULT;

export function nameBytes(name: string): Uint8Array {
  const out = new Uint8Array(32);
  out.set(new TextEncoder().encode(name).subarray(0, 32));
  return out;
}
export function readName(bytes: ReadonlyUint8Array): string {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(bytes.subarray(0, end === -1 ? bytes.length : end));
}

export async function createCircleIx(args: {
  host: TransactionSigner;
  mint: Address;
  tokenProgram: Address;
  id: bigint;
  name: string;
  contribution: bigint;
  size: number;
  periodSecs: number;
  requireSeeker?: boolean;
}): Promise<{ ix: Instruction; circle: Address }> {
  const circle = await circlePda(args.host.address, args.id);
  const vault = await tokenAccount(circle, args.mint, args.tokenProgram);
  const ix = getCreateCircleInstruction({
    host: args.host,
    config: await configPda(),
    circle,
    mint: args.mint,
    vault,
    tokenProgram: args.tokenProgram,
    associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
    systemProgram: SYSTEM_PROGRAM_ID,
    id: args.id,
    name: nameBytes(args.name),
    contribution: args.contribution,
    size: args.size,
    periodSecs: BigInt(args.periodSecs),
    requireSeeker: args.requireSeeker ?? false,
  });
  return { ix, circle };
}

export async function joinIx(args: {
  member: TransactionSigner;
  circle: Address;
  sgt?: { mint: Address; account: Address };
}): Promise<Instruction> {
  return getJoinCircleInstruction({
    member: args.member,
    config: await configPda(),
    circle: args.circle,
    seat: await seatPda(args.circle, args.member.address),
    memberRecord: await memberPda(args.member.address),
    sgtMint: args.sgt?.mint,
    sgtAccount: args.sgt?.account,
    systemProgram: SYSTEM_PROGRAM_ID,
  });
}

export async function vouchIx(args: {
  voucher: TransactionSigner;
  circle: Address;
  circleData: Circle;
  vouchee: Address;
  amount: bigint;
}): Promise<Instruction> {
  const c = args.circleData;
  return getVouchForInstruction({
    voucher: args.voucher,
    circle: args.circle,
    seat: await seatPda(args.circle, args.vouchee),
    vouch: await vouchPda(args.circle, args.voucher.address, args.vouchee),
    voucherRecord: await memberPda(args.voucher.address),
    voucherToken: await tokenAccount(args.voucher.address, c.mint, c.tokenProgram),
    vault: c.vault,
    mint: c.mint,
    tokenProgram: c.tokenProgram,
    systemProgram: SYSTEM_PROGRAM_ID,
    amount: args.amount,
  });
}

function withRemaining(ix: Instruction, extra: { address: Address; role: AccountRole }[]): Instruction {
  return { ...ix, accounts: [...(ix.accounts ?? []), ...extra] };
}

/** remaining accounts: [seat (w), member record (r)] for every member, join order. */
export async function startCircleIx(args: { caller: TransactionSigner; circle: Address; circleData: Circle }): Promise<Instruction> {
  const c = args.circleData;
  const extra: { address: Address; role: AccountRole }[] = [];
  for (const w of c.members.slice(0, c.joined)) {
    extra.push({ address: await seatPda(args.circle, w), role: AccountRole.WRITABLE });
    extra.push({ address: await memberPda(w), role: AccountRole.READONLY });
  }
  const ix = getStartCircleInstruction({ caller: args.caller, config: await configPda(), circle: args.circle });
  return withRemaining(ix, extra);
}

export async function contributeIx(args: { member: TransactionSigner; circle: Address; circleData: Circle }): Promise<Instruction> {
  const c = args.circleData;
  return getContributeInstruction({
    member: args.member,
    circle: args.circle,
    seat: await seatPda(args.circle, args.member.address),
    memberToken: await tokenAccount(args.member.address, c.mint, c.tokenProgram),
    vault: c.vault,
    mint: c.mint,
    tokenProgram: c.tokenProgram,
  });
}

/** Permissionless crank: closes the current round and pays its recipient. */
export async function closeRoundIx(args: { cranker: TransactionSigner; circle: Address; circleData: Circle }): Promise<Instruction> {
  const c = args.circleData;
  const recipient = c.order[c.round] as Address;
  const extra: { address: Address; role: AccountRole }[] = [];
  for (const w of c.members.slice(0, c.size)) {
    extra.push({ address: await seatPda(args.circle, w), role: AccountRole.WRITABLE });
  }
  const ix = getCloseRoundInstruction({
    cranker: args.cranker,
    config: await configPda(),
    circle: args.circle,
    recipientRecord: await memberPda(recipient),
    recipientToken: await tokenAccount(recipient, c.mint, c.tokenProgram),
    vault: c.vault,
    mint: c.mint,
    tokenProgram: c.tokenProgram,
  });
  return withRemaining(ix, extra);
}

/** Permissionless: settles one seat (refunds, record). Money never waits on SAS. */
export async function sealSeatIx(args: {
  payer: TransactionSigner;
  circle: Address;
  circleData: Circle;
  member: Address;
}): Promise<Instruction> {
  const c = args.circleData;
  return getSealSeatInstruction({
    payer: args.payer,
    config: await configPda(),
    circle: args.circle,
    seat: await seatPda(args.circle, args.member),
    memberRecord: await memberPda(args.member),
    memberToken: await tokenAccount(args.member, c.mint, c.tokenProgram),
    vault: c.vault,
    mint: c.mint,
    tokenProgram: c.tokenProgram,
  });
}

/** Permissionless: writes a sealed seat's notch through the Solana Attestation Service. */
export async function writeNotchIx(args: { payer: TransactionSigner; circle: Address; member: Address; config: Config }): Promise<Instruction> {
  const seat = await seatPda(args.circle, args.member);
  return getWriteNotchInstruction({
    payer: args.payer,
    config: await configPda(),
    circle: args.circle,
    seat,
    memberRecord: await memberPda(args.member),
    attester: await attesterPda(),
    credential: args.config.sasCredential,
    schema: args.config.sasSchema,
    attestation: await notchPda(args.config.sasCredential, args.config.sasSchema, seat),
    sasProgram: SAS_PROGRAM_ID,
    systemProgram: SYSTEM_PROGRAM_ID,
  });
}

export async function releaseVouchIx(args: {
  cranker: TransactionSigner;
  circle: Address;
  circleData: Circle;
  voucher: Address;
  vouchee: Address;
}): Promise<Instruction> {
  const c = args.circleData;
  return getReleaseVouchInstruction({
    cranker: args.cranker,
    circle: args.circle,
    seat: await seatPda(args.circle, args.vouchee),
    vouch: await vouchPda(args.circle, args.voucher, args.vouchee),
    voucherRecord: await memberPda(args.voucher),
    voucherToken: await tokenAccount(args.voucher, c.mint, c.tokenProgram),
    vault: c.vault,
    mint: c.mint,
    tokenProgram: c.tokenProgram,
  });
}

export const members = (c: Circle) => c.members.slice(0, c.joined) as Address[];
export const payoutOrder = (c: Circle) => c.order.slice(0, c.size).filter(isSet) as Address[];

// ── seat inboxes ──

/**
 * A seat's inbox: the token account (for the circle mint) owned by the seat
 * PDA. Anyone can send dollars here from any wallet or payment app; the
 * permissionless `pay_from_inbox` crank turns them into this seat's turns.
 */
export async function inboxAddress(circle: Address, member: Address, mint: Address, tokenProgram: Address): Promise<Address> {
  return tokenAccount(await seatPda(circle, member), mint, tokenProgram);
}

/** Creates the inbox token account if it does not exist yet (idempotent). */
export async function createInboxIx(args: { payer: TransactionSigner; circle: Address; member: Address; circleData: Circle }): Promise<Instruction> {
  const c = args.circleData;
  const seat = await seatPda(args.circle, args.member);
  return getCreateAssociatedTokenIdempotentInstruction({
    payer: args.payer,
    ata: await tokenAccount(seat, c.mint, c.tokenProgram),
    owner: seat,
    mint: c.mint,
    tokenProgram: c.tokenProgram,
  });
}

export async function payFromInboxIx(args: { cranker: TransactionSigner; circle: Address; member: Address; circleData: Circle }): Promise<Instruction> {
  const c = args.circleData;
  return getPayFromInboxInstruction({
    cranker: args.cranker,
    circle: args.circle,
    seat: await seatPda(args.circle, args.member),
    inbox: await inboxAddress(args.circle, args.member, c.mint, c.tokenProgram),
    vault: c.vault,
    mint: c.mint,
    tokenProgram: c.tokenProgram,
  });
}

export async function withdrawInboxIx(args: { member: TransactionSigner; circle: Address; circleData: Circle; amount: bigint }): Promise<Instruction> {
  const c = args.circleData;
  return getWithdrawInboxInstruction({
    member: args.member,
    circle: args.circle,
    seat: await seatPda(args.circle, args.member.address),
    inbox: await inboxAddress(args.circle, args.member.address, c.mint, c.tokenProgram),
    memberToken: await tokenAccount(args.member.address, c.mint, c.tokenProgram),
    mint: c.mint,
    tokenProgram: c.tokenProgram,
    amount: args.amount,
  });
}
