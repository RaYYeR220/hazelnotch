import { address } from '@solana/kit';
import { fetchNotches, summarize, usd } from '@hazelnotch/sdk';
import { bots } from '@hazelnotch/engine';
import { conn } from './lib.ts';
import { deployment, engineEnv } from './engine-env.ts';

const env = await engineEnv();
const b = await bots(env);
for (const [name, k] of Object.entries(b)) {
  const notches = await fetchNotches(conn.rpc, k.address, { schema: address(deployment.sasSchema), attester: address(deployment.attester) });
  const s = summarize(notches);
  console.log(name, k.address, `${s.circles} notches, ${s.turnsKept}/${s.turnsDue} kept, defaults ${s.defaults}, credit ${usd(s.creditLine)}`);
}
