import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  createKeyPairSignerFromBytes,
  generateKeyPairSigner,
  type Address,
  type KeyPairSigner,
} from '@solana/kit';
import { connect, type Connection } from '@hazelnotch/sdk';

export const RPC_URL = process.env.RPC_URL ?? 'https://rpc.magicblock.app/devnet';
export const WS_URL = process.env.WS_URL ?? 'wss://rpc.magicblock.app/devnet';
export const conn: Connection = connect(RPC_URL, WS_URL);

export async function loadSigner(path: string): Promise<KeyPairSigner> {
  const bytes = new Uint8Array(JSON.parse(readFileSync(path, 'utf8')));
  return createKeyPairSignerFromBytes(bytes);
}

/** Load a keypair file, creating it the first time. */
export async function loadOrCreate(path: string): Promise<KeyPairSigner> {
  if (existsSync(path)) return loadSigner(path);
  mkdirSync(dirname(path), { recursive: true });
  const signer = await generateKeyPairSigner(true);
  const pair = (signer as unknown as { keyPair: CryptoKeyPair }).keyPair;
  const priv = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).slice(-32);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  writeFileSync(path, JSON.stringify([...priv, ...pub]));
  return loadSigner(path);
}

export async function solBalance(a: Address): Promise<number> {
  const { value } = await conn.rpc.getBalance(a).send();
  return Number(value) / 1e9;
}

export function writeJson(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n');
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
