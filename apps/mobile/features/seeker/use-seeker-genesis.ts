import { hasSeekerGenesisToken } from '@solana-mobile/skr-genesis-token'
import { Address, createSolanaRpc } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

// Seeker Genesis Tokens live on mainnet only, so this reads mainnet even while the app itself runs
// on devnet: the wallet address is the same on every cluster. The public endpoint is rate-limited;
// swap in a keyed RPC for anything beyond a demo.
const MAINNET_RPC_URL = 'https://api.mainnet-beta.solana.com'
const mainnetRpc = createSolanaRpc(MAINNET_RPC_URL)

/** `data` is true when the connected wallet holds a Seeker Genesis Token. */
export function useSeekerGenesis(owner: Address | undefined) {
  return useQuery({
    enabled: !!owner,
    queryFn: ({ signal }) => hasSeekerGenesisToken(mainnetRpc, owner!, { abortSignal: signal }),
    queryKey: ['seeker-genesis-token', owner],
    retry: 1,
    staleTime: 10 * 60 * 1000,
  })
}
