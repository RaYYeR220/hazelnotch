import { availableCredit, configPda, creditLine, fetchConfig } from '@hazelnotch/sdk';
import { bots, memberRecords } from '@hazelnotch/engine';
import { engineEnv, json } from '@/lib/server';

// The four members already sitting in every demo circle (and Chidi, who
// vouches for Bo), with their live records.
export async function GET() {
  try {
    const env = await engineEnv();
    const b = await bots(env);
    const cfg = await fetchConfig(env.conn.rpc, await configPda());
    const order = [
      ['ada', 'Ada'],
      ['kofi', 'Kofi'],
      ['bo', 'Bo'],
      ['chidi', 'Chidi'],
    ] as const;
    const recs = await memberRecords(
      env,
      order.map(([k]) => b[k].address),
    );
    return json(
      recs.map((r, i) => {
        const line = r.record ? creditLine(r.record.paidOnTime, r.record.defaultedAmount, cfg.data) : 0n;
        return {
          key: order[i][0],
          name: order[i][1],
          wallet: r.wallet,
          notches: r.record?.notches ?? 0,
          defaults: r.record?.defaults ?? 0,
          creditLine: line,
          creditAvailable: r.record ? availableCredit(line, r.record.creditInUse) : 0n,
        };
      }),
      { headers: { 'cache-control': 'public, s-maxage=20' } },
    );
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, { status: 503 });
  }
}
