import { readFileSync } from 'node:fs';
import { address } from '@solana/kit';
import type { EngineEnv } from '@hazelnotch/engine';
import { conn, loadSigner } from './lib.ts';

const deployment = JSON.parse(readFileSync('deployments/devnet.json', 'utf8'));

export async function engineEnv(): Promise<EngineEnv> {
  const seedHex = process.env.BOT_SEED ?? readFileSync('keys/bot-seed.hex', 'utf8').trim();
  return {
    conn,
    admin: await loadSigner('keys/admin.json'),
    botSeed: new Uint8Array(Buffer.from(seedHex, 'hex')),
    mint: address(deployment.testUsdMint),
  };
}

export { deployment };
