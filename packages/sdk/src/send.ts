import {
  appendTransactionMessageInstructions,
  isSolanaError,
  SOLANA_ERROR__BLOCK_HEIGHT_EXCEEDED,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  getSignatureFromTransaction,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type Rpc,
  type RpcSubscriptions,
  type Signature,
  type SolanaRpcApi,
  type SolanaRpcSubscriptionsApi,
  type TransactionSigner,
} from '@solana/kit';
import { getSetComputeUnitLimitInstruction, getSetComputeUnitPriceInstruction } from '@solana-program/compute-budget';

export type Connection = {
  rpc: Rpc<SolanaRpcApi>;
  subs: RpcSubscriptions<SolanaRpcSubscriptionsApi>;
};

export function connect(url: string, wsUrl?: string): Connection {
  const ws = wsUrl ?? url.replace(/^http/, 'ws');
  return { rpc: createSolanaRpc(url), subs: createSolanaRpcSubscriptions(ws) };
}

/**
 * Sign with every signer named in the instructions and wait for confirmation.
 * If the blockhash expires before the transaction lands it is rebuilt with a
 * fresh one (the expired copy can no longer land, so this never double-sends).
 */
export async function send(
  conn: Connection,
  feePayer: TransactionSigner,
  ixs: Instruction[],
  opts: { computeUnits?: number; microLamports?: bigint; attempts?: number } = {},
): Promise<Signature> {
  const attempts = opts.attempts ?? 4;
  for (let i = 1; ; i++) {
    try {
      return await sendOnce(conn, feePayer, ixs, opts);
    } catch (e) {
      if (i < attempts && isSolanaError(e, SOLANA_ERROR__BLOCK_HEIGHT_EXCEEDED)) continue;
      throw e;
    }
  }
}

async function sendOnce(
  conn: Connection,
  feePayer: TransactionSigner,
  ixs: Instruction[],
  opts: { computeUnits?: number; microLamports?: bigint },
): Promise<Signature> {
  const { value: blockhash } = await conn.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
  const budget: Instruction[] = [
    getSetComputeUnitLimitInstruction({ units: opts.computeUnits ?? 400_000 }),
    getSetComputeUnitPriceInstruction({ microLamports: opts.microLamports ?? 50_000n }),
  ];
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions([...budget, ...ixs], m),
  );
  const signed = await signTransactionMessageWithSigners(message);
  const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc: conn.rpc, rpcSubscriptions: conn.subs });
  await sendAndConfirm(signed as Parameters<typeof sendAndConfirm>[0], { commitment: 'confirmed', skipPreflight: false, maxRetries: 5n });
  return getSignatureFromTransaction(signed);
}
