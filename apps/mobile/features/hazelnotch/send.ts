import { SeekerConnect, SeekerConnectError } from '@solana-mobile/seeker-connect-react-native'
import { getSetComputeUnitLimitInstruction, getSetComputeUnitPriceInstruction } from '@solana-program/compute-budget'
import {
  Address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase58Decoder,
  getBase64EncodedWireTransaction,
  getTransactionEncoder,
  Instruction,
  pipe,
  Rpc,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  Signature,
  SolanaRpcApi,
} from '@solana/kit'
import { describeTransactionError } from './errors'

export interface SendOptions {
  /**
   * True once the transaction's effect is visible on-chain (a seat exists, a round is marked paid...).
   * Used when the wallet session drops after signing: we check the chain instead of signing twice.
   */
  landed?: () => Promise<boolean>
  /** An account the transaction writes; its newest signature is reported if the wallet never returned one. */
  probe?: Address
  computeUnits?: number
}

/** Thrown when the wallet session dropped and the chain does not show the transaction either. */
export class UnconfirmedError extends Error {}

type Wallet = typeof SeekerConnect

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Builds, simulates, signs (in the wallet) and confirms one transaction. The blockhash is fetched after the
 * account is authorized and right before the wallet opens, so a slow hand-off does not start the clock early.
 */
export async function signAndSend(
  rpc: Rpc<SolanaRpcApi>,
  wallet: Wallet,
  feePayer: Address,
  instructions: Instruction[],
  options: SendOptions = {},
): Promise<string> {
  const { context, value: blockhash } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
  const transaction = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) =>
      appendTransactionMessageInstructions(
        [
          getSetComputeUnitLimitInstruction({ units: options.computeUnits ?? 300_000 }),
          getSetComputeUnitPriceInstruction({ microLamports: 20_000n }),
          ...instructions,
        ],
        m,
      ),
    compileTransaction,
  )

  // Fail fast with the program's own message instead of a wallet round trip that is bound to fail.
  const simulation = await rpc
    .simulateTransaction(getBase64EncodedWireTransaction(transaction), {
      commitment: 'confirmed',
      encoding: 'base64',
      replaceRecentBlockhash: true,
      sigVerify: false,
    })
    .send()
  if (simulation.value.err) {
    throw new Error(describeTransactionError(simulation.value.err, simulation.value.logs))
  }

  const payload = new Uint8Array(getTransactionEncoder().encode(transaction))
  let signature: string
  try {
    const [raw] = await wallet.signAndSendTransactions([payload], {
      commitment: 'confirmed',
      minContextSlot: Number(context.slot),
    })
    signature = getBase58Decoder().decode(raw)
  } catch (error) {
    if (error instanceof SeekerConnectError && error.code === 'session-closed' && options.landed) {
      return recoverAfterClosedSession(rpc, options)
    }
    throw friendlyWalletError(error)
  }
  await confirm(rpc, signature, blockhash.lastValidBlockHeight)
  return signature
}

async function confirm(rpc: Rpc<SolanaRpcApi>, signature: string, lastValidBlockHeight: bigint) {
  for (let i = 0; i < 90; i++) {
    const { value } = await rpc
      .getSignatureStatuses([signature as Signature])
      .send()
      .catch(() => ({ value: [null] }))
    const status = value[0]
    if (status?.err) throw new Error(describeTransactionError(status.err))
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return
    if (i % 5 === 4) {
      const height = await rpc
        .getBlockHeight({ commitment: 'confirmed' })
        .send()
        .catch(() => 0n)
      if (height > lastValidBlockHeight) {
        throw new Error('The transaction expired before it landed. Nothing was charged; try again.')
      }
    }
    await sleep(1000)
  }
  throw new UnconfirmedError(`Sent ${signature.slice(0, 8)}… but it is not confirmed yet. Check the explorer.`)
}

async function recoverAfterClosedSession(rpc: Rpc<SolanaRpcApi>, options: SendOptions): Promise<string> {
  for (let i = 0; i < 20; i++) {
    if (await options.landed!().catch(() => false)) {
      if (options.probe) {
        const recent = await rpc
          .getSignaturesForAddress(options.probe, { commitment: 'confirmed', limit: 1 })
          .send()
          .catch(() => [])
        if (recent[0]) return recent[0].signature
      }
      return 'confirmed on-chain'
    }
    await sleep(2000)
  }
  throw new UnconfirmedError('The wallet closed before answering and the transaction is not on-chain. Try again.')
}

function friendlyWalletError(error: unknown): Error {
  if (error instanceof SeekerConnectError) {
    switch (error.code) {
      case 'request-declined':
      case 'authorization-declined':
      case 'cancelled':
        return new Error('Declined in the wallet.')
      case 'no-wallet-found':
        return new Error('No Mobile Wallet Adapter wallet is installed on this phone.')
      default:
        return new Error(`Wallet: ${error.message} (${error.code})`)
    }
  }
  return error instanceof Error ? error : new Error(String(error))
}
