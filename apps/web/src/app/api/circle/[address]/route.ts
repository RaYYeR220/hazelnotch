import { isAddress, type Address } from '@solana/kit';
import { circleSnapshot, json } from '@/lib/server';

export async function GET(_req: Request, ctx: RouteContext<'/api/circle/[address]'>) {
  const { address } = await ctx.params;
  if (!isAddress(address)) return json({ error: 'not an address' }, { status: 400 });
  const snap = await circleSnapshot(address as Address);
  return snap ? json(snap) : json({ error: 'no such circle' }, { status: 404 });
}
