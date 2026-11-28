import { createDemoCircle } from '@hazelnotch/engine';
import { engineEnv, json } from '@/lib/server';

export const maxDuration = 60;

// Sets up a fresh five-seat demo circle on devnet with one seat left open.
export async function POST() {
  try {
    const env = await engineEnv();
    const plan = await createDemoCircle(env, { periodSecs: 20 });
    return json(plan);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
