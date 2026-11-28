import { isAddress, type Address } from '@solana/kit';
import { ensureInbox } from '@hazelnotch/engine';
import { engineEnv, json } from '@/lib/server';

export const maxDuration = 30;

// Returns (creating if needed) the inbox of a member's seat: the token account
// owned by the seat PDA that anyone can pay a turn into.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { circle?: string; member?: string };
  if (!body.circle || !isAddress(body.circle) || !body.member || !isAddress(body.member))
    return json({ error: 'circle and member required' }, { status: 400 });
  try {
    const inbox = await ensureInbox(await engineEnv(), body.circle as Address, body.member as Address);
    return json({ inbox });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
