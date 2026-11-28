import { createDemoCircle } from '@hazelnotch/engine';
import { engineEnv, json } from '@/lib/server';

export const maxDuration = 60;

// Sets up a fresh five-seat demo circle on devnet with one seat left open.
// Phones hop to a wallet app to sign, so they can ask for longer rounds.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { periodSecs?: number };
  const periodSecs = Math.min(90, Math.max(20, Math.round(Number(body.periodSecs) || 25)));
  try {
    const env = await engineEnv();
    const plan = await createDemoCircle(env, { periodSecs });
    return json({ ...plan, periodSecs });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
