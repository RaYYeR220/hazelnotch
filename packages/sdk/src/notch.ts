// Reading notches: Solana Attestation Service records written by the program.
// Any app can use these to price trust in a wallet without asking us.

import {
  AccountRole,
  getAddressDecoder,
  getAddressEncoder,
  getBase64Encoder,
  getUtf8Encoder,
  type Address,
  type Base58EncodedBytes,
  type Instruction,
  type Rpc,
  type SolanaRpcApi,
} from '@solana/kit';
import { SAS_PROGRAM_ID, SYSTEM_PROGRAM_ID } from './addresses.ts';

export const NOTCH_LAYOUT = [13, 13, 1, 1, 3, 3, 1, 10, 8] as const;
export const NOTCH_FIELDS = [
  'subject',
  'circle',
  'turns_kept',
  'turns_due',
  'paid',
  'credit_line',
  'upfront_bps',
  'defaulted',
  'sealed_at',
] as const;

export type Notch = {
  address: Address;
  /** The seat this notch closes (also the SAS nonce). */
  seat: Address;
  credential: Address;
  schema: Address;
  /** Who signed it — must be the program's attester PDA. */
  signer: Address;
  subject: Address;
  circle: Address;
  turnsKept: number;
  turnsDue: number;
  paid: bigint;
  creditLine: bigint;
  upfrontBps: number;
  defaulted: boolean;
  sealedAt: number;
};

const A = getAddressDecoder();

// Attestation account: disc(1) nonce(32) credential(32) schema(32) data(u32+n) signer(32) expiry(8) token(32)
export const SCHEMA_OFFSET = 65;
export const DATA_OFFSET = 101;
export const SUBJECT_OFFSET = DATA_OFFSET + 4;

export function decodeNotch(address: Address, raw: Uint8Array): Notch {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const len = dv.getUint32(97, true);
  const d = DATA_OFFSET;
  const signerAt = d + len;
  return {
    address,
    seat: A.decode(raw.subarray(1, 33)),
    credential: A.decode(raw.subarray(33, 65)),
    schema: A.decode(raw.subarray(65, 97)),
    signer: A.decode(raw.subarray(signerAt, signerAt + 32)),
    subject: A.decode(raw.subarray(d + 4, d + 36)),
    circle: A.decode(raw.subarray(d + 40, d + 72)),
    turnsKept: dv.getUint16(d + 72, true),
    turnsDue: dv.getUint16(d + 74, true),
    paid: dv.getBigUint64(d + 76, true),
    creditLine: dv.getBigUint64(d + 84, true),
    upfrontBps: dv.getUint16(d + 92, true),
    defaulted: raw[d + 94] === 1,
    sealedAt: Number(dv.getBigInt64(d + 95, true)),
  };
}

/**
 * Every notch for `wallet` under the Hazelnotch schema, newest first. Only
 * records signed by `attester` (the program's PDA) are returned, so a notch
 * cannot be forged by anyone else.
 */
export async function fetchNotches(
  rpc: Rpc<SolanaRpcApi>,
  wallet: Address,
  opts: { schema: Address; attester: Address },
): Promise<Notch[]> {
  const accounts = await rpc
    .getProgramAccounts(SAS_PROGRAM_ID, {
      encoding: 'base64',
      filters: [
        { memcmp: { offset: BigInt(SCHEMA_OFFSET), bytes: opts.schema as unknown as Base58EncodedBytes, encoding: 'base58' } },
        { memcmp: { offset: BigInt(SUBJECT_OFFSET), bytes: wallet as unknown as Base58EncodedBytes, encoding: 'base58' } },
      ],
    })
    .send();
  const b64 = getBase64Encoder();
  return accounts
    .map((a) => decodeNotch(a.pubkey, new Uint8Array(b64.encode(a.account.data[0]))))
    .filter((n) => n.signer === opts.attester)
    .sort((x, y) => y.sealedAt - x.sealedAt);
}

/** A plain-language summary a lender (or the member) can read. */
export function summarize(notches: Notch[]) {
  const kept = notches.reduce((s, n) => s + n.turnsKept, 0);
  const due = notches.reduce((s, n) => s + n.turnsDue, 0);
  const defaults = notches.filter((n) => n.defaulted).length;
  const paid = notches.reduce((s, n) => s + n.paid, 0n);
  const latest = notches[0];
  return {
    circles: notches.length,
    turnsKept: kept,
    turnsDue: due,
    defaults,
    paid,
    creditLine: latest?.creditLine ?? 0n,
    onTimeRate: due === 0 ? 0 : kept / due,
  };
}

// ── one-time setup of the credential and schema (admin) ──

const u32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
};
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const str = (s: string) => {
  const b = getUtf8Encoder().encode(s) as Uint8Array;
  return cat(u32(b.length), b);
};

export function createCredentialInstruction(args: {
  payer: Address;
  authority: Address;
  credential: Address;
  name: string;
  signers: Address[];
}): Instruction {
  const enc = (a: Address) => new Uint8Array(getAddressEncoder().encode(a));
  return {
    programAddress: SAS_PROGRAM_ID,
    accounts: [
      { address: args.payer, role: AccountRole.WRITABLE_SIGNER },
      { address: args.credential, role: AccountRole.WRITABLE },
      { address: args.authority, role: AccountRole.READONLY_SIGNER },
      { address: SYSTEM_PROGRAM_ID, role: AccountRole.READONLY },
    ],
    data: cat(new Uint8Array([0]), str(args.name), u32(args.signers.length), ...args.signers.map(enc)),
  };
}

export function createSchemaInstruction(args: {
  payer: Address;
  authority: Address;
  credential: Address;
  schema: Address;
  name: string;
  description: string;
}): Instruction {
  return {
    programAddress: SAS_PROGRAM_ID,
    accounts: [
      { address: args.payer, role: AccountRole.WRITABLE_SIGNER },
      { address: args.authority, role: AccountRole.READONLY_SIGNER },
      { address: args.credential, role: AccountRole.READONLY },
      { address: args.schema, role: AccountRole.WRITABLE },
      { address: SYSTEM_PROGRAM_ID, role: AccountRole.READONLY },
    ],
    data: cat(
      new Uint8Array([1]),
      str(args.name),
      str(args.description),
      u32(NOTCH_LAYOUT.length),
      new Uint8Array(NOTCH_LAYOUT),
      u32(NOTCH_FIELDS.length),
      ...NOTCH_FIELDS.map(str),
    ),
  };
}
