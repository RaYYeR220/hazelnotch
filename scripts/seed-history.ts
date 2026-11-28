// Gives two demo members a real history before the first demo: Ada finishes
// two small circles and Kofi one, every turn paid on time, every seat sealed
// with a notch through the Solana Attestation Service.
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import type { Address, KeyPairSigner } from '@solana/kit';
import { contributeIx, createCircleIx, fetchMaybeCircle, joinIx, send } from '@hazelnotch/sdk';
import { ensureBots, tick, USD } from '@hazelnotch/engine';
import { engineEnv } from './engine-env.ts';
import { writeJson, sleep } from './lib.ts';

const env = await engineEnv();
const b = await ensureBots(env);

async function runCircle(host: KeyPairSigner, members: KeyPairSigner[], label: string): Promise<Address> {
  const id = BigInt(Date.now());
  const { ix, circle } = await createCircleIx({
    host,
    mint: env.mint,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
    id,
    name: label,
    contribution: 20n * USD,
    size: members.length,
    periodSecs: 60,
  });
  await send(env.conn, host, [ix]);
  for (const m of members) await send(env.conn, m, [await joinIx({ member: m, circle })]);
  for (let i = 0; i < 40; i++) {
    const r = await tick(env, circle);
    console.log(label, r.status, r.round, r.actions.join(' '));
    if (r.status === 'Closed') break;
    await sleep(1500);
  }
  return circle;
}

const first = await runCircle(b.ada, [b.ada, b.kofi, b.chidi], 'Seed circle 1');
const second = await runCircle(b.ada, [b.ada, b.chidi], 'Seed circle 2');
const c = await fetchMaybeCircle(env.conn.rpc, second);
console.log('done', first, second, c.exists ? c.data.status : 'missing');
writeJson('deployments/devnet-seed.json', { circles: [first, second], ada: b.ada.address, kofi: b.kofi.address, chidi: b.chidi.address });
void contributeIx;
