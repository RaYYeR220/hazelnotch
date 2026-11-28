import { isAddress, type Address } from '@solana/kit';
import { creditLine, availableCredit, fetchConfig, fetchMaybeMember, fetchNotches, configPda, memberPda, summarize } from '@hazelnotch/sdk';
import { engineEnv, json } from '@/lib/server';
import { deployment } from '@/lib/deployment';

// A wallet's notches, read straight from the Solana Attestation Service, plus
// the live credit line the program would price its next payout from.
export async function GET(_req: Request, ctx: RouteContext<'/api/notches/[wallet]'>) {
  const { wallet } = await ctx.params;
  if (!isAddress(wallet)) return json({ error: 'not an address' }, { status: 400 });
  const env = await engineEnv();
  const rpc = env.conn.rpc;
  const [notches, cfg, rec] = await Promise.all([
    fetchNotches(rpc, wallet as Address, { schema: deployment.sasSchema, attester: deployment.attester }),
    fetchConfig(rpc, await configPda()),
    fetchMaybeMember(rpc, await memberPda(wallet as Address)),
  ]);
  const r = rec.exists ? rec.data : null;
  const line = r ? creditLine(r.paidOnTime, r.defaultedAmount, cfg.data) : 0n;
  return json({
    wallet,
    summary: summarize(notches),
    notches,
    record: r,
    creditLine: line,
    creditAvailable: r ? availableCredit(line, r.creditInUse) : 0n,
  });
}
