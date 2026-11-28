import { Address, address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError, NotchesResponse } from './api'
import { balances, chainNotches, findMyCircles, summarizeCircles } from './chain'
import { rememberedCircles } from './store'

export function useBalances(wallet: Address | undefined) {
  return useQuery({
    enabled: !!wallet,
    queryFn: () => balances(wallet!),
    queryKey: ['balances', wallet],
    refetchInterval: 20_000,
  })
}

/**
 * Circles this wallet sits in: on-chain Seat accounts found with getProgramAccounts, merged with the
 * circles remembered locally at join time (so a just-joined circle shows up even if the RPC lags).
 */
export function useMyCircles(wallet: Address | undefined) {
  return useQuery({
    enabled: !!wallet,
    queryFn: async () => {
      const [onChain, local] = await Promise.all([
        findMyCircles(wallet!).catch(() => [] as Address[]),
        rememberedCircles(wallet!),
      ])
      const all = [...new Set<string>([...onChain, ...local])].map((a) => address(a))
      const circles = await summarizeCircles(all)
      const rank = { Active: 0, Forming: 1, Settling: 2, Closed: 3 } as const
      return circles.sort((a, b) => rank[a.status] - rank[b.status])
    },
    queryKey: ['my-circles', wallet],
    refetchInterval: 30_000,
  })
}

/** The notch passport: the server's /api/notches, or the same data read straight from the chain. */
export function useNotches(wallet: Address | undefined) {
  return useQuery({
    enabled: !!wallet,
    queryFn: async (): Promise<NotchesResponse & { source: 'server' | 'chain' }> => {
      try {
        return { ...(await api.notches(wallet!)), source: 'server' }
      } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) throw error
        return { ...(await chainNotches(wallet!)), source: 'chain' }
      }
    },
    queryKey: ['notches', wallet],
    refetchInterval: 30_000,
  })
}
