import { isAddress, type Address } from '@solana/kit';
import { faucet } from '@hazelnotch/engine';
import { engineEnv, json } from '@/lib/server';

export const maxDuration = 30;

const recent = new Map<string, number>();

// Devnet only: a little SOL for fees and $200 of test dollars for a new wallet.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { wallet?: string };
  if (!body.wallet || !isAddress(body.wallet)) return json({ error: 'wallet address required' }, { status: 400 });
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  const last = recent.get(ip) ?? 0;
  if (Date.now() - last < 20_000) return json({ error: 'slow down — one top-up every 20 seconds' }, { status: 429 });
  recent.set(ip, Date.now());
  try {
    const env = await engineEnv();
    const sig = await faucet(env, body.wallet as Address);
    return json({ signature: sig });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
