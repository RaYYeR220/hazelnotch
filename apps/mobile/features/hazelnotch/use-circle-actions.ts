import { contributeIx, joinIx, seatPda, vouchIx, vouchPda } from '@hazelnotch/sdk'
import { Address, createNoopSigner } from '@solana/kit'
import { useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { loadCircle, paidRound, seatExists, vouchExists } from './chain'
import { rememberCircle } from './store'

/**
 * The member's own writes. Each one builds the SDK instruction with a no-op signer for the wallet's
 * address (the real signature comes from the wallet), and tells the sender how to recognise the
 * transaction on-chain if the wallet session drops before it answers.
 */
export function useCircleActions() {
  const { account, sendTransactions } = useSeekerWallet()
  const queryClient = useQueryClient()

  return useMemo(() => {
    function me(): Address {
      if (!account) throw new Error('Connect a wallet first')
      return account.address
    }

    async function freshCircle(circle: Address) {
      const data = await loadCircle(circle)
      if (!data) throw new Error('That circle does not exist on devnet')
      return data
    }

    function refresh() {
      void queryClient.invalidateQueries({ queryKey: ['my-circles'] })
      void queryClient.invalidateQueries({ queryKey: ['balances'] })
    }

    return {
      async join(circle: Address) {
        const wallet = me()
        const ix = await joinIx({ circle, member: createNoopSigner(wallet) })
        const signature = await sendTransactions([ix], {
          landed: () => seatExists(circle, wallet),
          probe: await seatPda(circle, wallet),
        })
        await rememberCircle(wallet, circle)
        refresh()
        return signature
      },

      async pay(circle: Address) {
        const wallet = me()
        const data = await freshCircle(circle)
        const ix = await contributeIx({ circle, circleData: data, member: createNoopSigner(wallet) })
        const signature = await sendTransactions([ix], {
          landed: () => paidRound(circle, wallet, data.round),
          probe: await seatPda(circle, wallet),
        })
        refresh()
        return signature
      },

      async vouch(circle: Address, vouchee: Address, amount: bigint) {
        const wallet = me()
        const data = await freshCircle(circle)
        const ix = await vouchIx({ amount, circle, circleData: data, vouchee, voucher: createNoopSigner(wallet) })
        const signature = await sendTransactions([ix], {
          landed: () => vouchExists(circle, wallet, vouchee),
          probe: await vouchPda(circle, wallet, vouchee),
        })
        await rememberCircle(wallet, circle)
        refresh()
        return signature
      },
    }
  }, [account, queryClient, sendTransactions])
}
