import { isAddress, type Address } from '@solana/kit';
import { payIntoInbox } from '@hazelnotch/engine';
import { engineEnv, json } from '@/lib/server';

export const maxDuration = 30;

// Demo: a relative outside the circle pays a member's turn with a plain token
// transfer into the seat's inbox. The crank credits it on the next tick.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { circle?: string; member?: string };
  if (!body.circle || !isAddress(body.circle) || !body.member || !isAddress(body.member))
    return json({ error: 'circle and member required' }, { status: 400 });
  try {
    const signature = await payIntoInbox(await engineEnv(), body.circle as Address, body.member as Address);
    return json({ signature });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
