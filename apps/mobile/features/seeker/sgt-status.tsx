import { Address } from '@solana/kit'
import { Small } from '@/components/ui'
import { theme } from '@/constants/theme'
import { useSeekerGenesis } from './use-seeker-genesis'

/** "Seeker Genesis Token (mainnet): …". An RPC failure says so instead of claiming the token is absent. */
export function SgtStatus({ owner }: { owner: Address | undefined }) {
  const genesis = useSeekerGenesis(owner)
  if (!owner) return null
  const value = genesis.isPending
    ? 'checking…'
    : genesis.isError
      ? "couldn't check right now"
      : genesis.data
        ? 'held ✓'
        : 'not held by this wallet'
  return (
    <Small style={genesis.data ? { color: theme.color.success } : undefined}>
      Seeker Genesis Token (mainnet): {value}
    </Small>
  )
}
