'use client';

import { createKeyPairSignerFromPrivateKeyBytes, type Address, type KeyPairSigner } from '@solana/kit';
import { connect, contributeIx, fetchMaybeCircle, joinIx, send, vouchIx, type Connection } from '@hazelnotch/sdk';
import { PUBLIC_RPC, PUBLIC_WS } from './deployment';

let conn: Connection | null = null;
export function connection(): Connection {
  conn ??= connect(PUBLIC_RPC, PUBLIC_WS);
  return conn;
}

const KEY = 'hazelnotch.devnet-wallet.v1';

/**
 * A devnet-only wallet kept in this browser so anyone can run a circle with
 * zero setup. Its key never leaves the page; every transaction it signs is a
 * real devnet transaction.
 */
export async function browserWallet(): Promise<KeyPairSigner> {
  let hex = localStorage.getItem(KEY);
  if (!hex) {
    const b = crypto.getRandomValues(new Uint8Array(32));
    hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY, hex);
  }
  const bytes = new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));
  return createKeyPairSignerFromPrivateKeyBytes(bytes);
}

export function forgetBrowserWallet() {
  localStorage.removeItem(KEY);
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? `request failed (${r.status})`);
  return j as T;
}

export const api = {
  faucet: (wallet: Address) => post<{ signature: string | null }>('/api/faucet', { wallet }),
  newDemo: () => post<{ circle: Address; walker: Address; voucher: Address; host: Address }>('/api/demo/new', {}),
  tick: (circle: Address, walker?: Address) => post<TickResponse>('/api/demo/tick', { circle, walker }),
  notches: async (wallet: Address) => (await fetch(`/api/notches/${wallet}`)).json() as Promise<NotchesResponse>,
  residents: async () => (await fetch('/api/demo/residents')).json() as Promise<Resident[]>,
};

export async function joinCircle(wallet: KeyPairSigner, circle: Address) {
  return send(connection(), wallet, [await joinIx({ member: wallet, circle })]);
}

export async function payTurn(wallet: KeyPairSigner, circle: Address) {
  const c = await fetchMaybeCircle(connection().rpc, circle);
  if (!c.exists) throw new Error('circle not found');
  return send(connection(), wallet, [await contributeIx({ member: wallet, circle, circleData: c.data })]);
}

export async function vouchFor(wallet: KeyPairSigner, circle: Address, vouchee: Address, amount: bigint) {
  const c = await fetchMaybeCircle(connection().rpc, circle);
  if (!c.exists) throw new Error('circle not found');
  return send(connection(), wallet, [await vouchIx({ voucher: wallet, circle, circleData: c.data, vouchee, amount })]);
}

// ── API shapes (bigints arrive as strings) ──

export type SeatView = {
  turn: number;
  status: 'Waiting' | 'Received' | 'Defaulted' | 'Sealed';
  defaulted: boolean;
  paidMask: number;
  lateMask: number;
  missedMask: number;
  holdback: string;
  creditUsed: string;
  vouchIn: string;
  vouchUsed: string;
  pot: string;
  received: string;
  paidTotal: string;
  notch: string;
};

export type MemberView = {
  wallet: Address;
  name: string | null;
  seat: SeatView | null;
  record: { circlesCompleted: number; turnsKept: number; defaults: number; paidOnTime: string; notches: number; creditInUse: string } | null;
  creditLine: string;
  creditAvailable: string;
};

export type Snapshot = {
  address: Address;
  name: string;
  status: 'Forming' | 'Active' | 'Settling' | 'Closed';
  round: number;
  size: number;
  joined: number;
  contribution: string;
  periodSecs: number;
  roundDeadline: number;
  graceSecs: number;
  now: number;
  reserve: string;
  paidOutTotal: string;
  coveredTotal: string;
  shortfallTotal: string;
  defaults: number;
  vouchTotal: string;
  roundCollected: string;
  order: Address[];
  feeBps: number;
  vault: Address;
  members: MemberView[];
};

export type Resident = {
  key: string;
  name: string;
  wallet: Address;
  notches: number;
  defaults: number;
  creditLine: string;
  creditAvailable: string;
};

export type TickResponse = { actions: string[]; status: string; round: number; snapshot: Snapshot };

export type NotchView = {
  address: Address;
  seat: Address;
  subject: Address;
  circle: Address;
  turnsKept: number;
  turnsDue: number;
  paid: string;
  creditLine: string;
  upfrontBps: number;
  defaulted: boolean;
  sealedAt: number;
};

export type NotchesResponse = {
  wallet: Address;
  summary: { circles: number; turnsKept: number; turnsDue: number; defaults: number; paid: string; creditLine: string; onTimeRate: number };
  notches: NotchView[];
  creditLine: string;
  creditAvailable: string;
};

export const dollars = (s: string | bigint, digits = 0) => {
  const n = Number(BigInt(s)) / 1e6;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};
