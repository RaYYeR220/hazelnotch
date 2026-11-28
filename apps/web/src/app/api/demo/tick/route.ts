import { isAddress, type Address } from '@solana/kit';
import { tick } from '@hazelnotch/engine';
import { circleSnapshot, engineEnv, json } from '@/lib/server';

export const maxDuration = 60;

// Turns the crank on a circle: bot turns, round closes, seals, vouch releases.
// Every action it takes is permissionless on-chain.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { circle?: string; walker?: string };
  if (!body.circle || !isAddress(body.circle)) return json({ error: 'circle address required' }, { status: 400 });
  const walker = body.walker && isAddress(body.walker) ? (body.walker as Address) : undefined;
  const env = await engineEnv();
  let result: { actions: string[]; status?: string; round?: number; error?: string } = { actions: [] };
  try {
    result = await tick(env, body.circle as Address, { walker });
  } catch (e) {
    result.error = String((e as Error).message ?? e);
  }
  try {
    const snapshot = await circleSnapshot(body.circle as Address);
    return json({ ...result, snapshot });
  } catch (e) {
    // The devnet RPC sometimes stalls for a few seconds; the client retries.
    return json({ ...result, error: `devnet RPC busy: ${String((e as Error).message ?? e)}` }, { status: 503 });
  }
}
