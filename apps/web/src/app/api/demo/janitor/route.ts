import { finishStaleCircles } from '@hazelnotch/engine';
import { engineEnv, json } from '@/lib/server';

export const maxDuration = 60;

// Carries demo circles that visitors walked away from to the end, so the
// resident members' credit is never left tied up. Every step is permissionless.
export async function POST() {
  try {
    const result = await finishStaleCircles(await engineEnv(), { budgetMs: 45_000, maxCircles: 3 });
    return json(result);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
