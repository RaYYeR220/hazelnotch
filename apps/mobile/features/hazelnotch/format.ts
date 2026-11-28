import { usd } from '@hazelnotch/sdk'

/** Dollars from a 6-decimal amount (bigint or its decimal string). */
export const money = (amount: bigint | string | number) => usd(BigInt(amount))

export const short = (a: string, n = 4) => (a.length > n * 2 + 1 ? `${a.slice(0, n)}…${a.slice(-n)}` : a)

export const sol = (lamports: bigint) => `${(Number(lamports) / 1e9).toFixed(3)} SOL`

/** "You", the demo bot's name, or a shortened address. */
export function displayName(wallet: string, name: string | null | undefined, me: string | undefined) {
  if (me && wallet === me) return 'You'
  return name ?? short(wallet)
}

export function countdown(seconds: number) {
  if (seconds <= 0) return '0s'
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return m > 0 ? `${m}m ${s.toString().padStart(2, '0')}s` : `${s}s`
}

/** The tick endpoint's action labels ("pay:Ab12:<sig>", "close:2:<sig>", "seal:..: skipped (...)") in words. */
export function describeAction(action: string, names: Record<string, string>): { text: string; signature?: string } {
  const skipped = action.includes(': skipped')
  const [kind, who, sig] = action.split(':')
  const person = who ? (names[who] ?? who) : ''
  const possessive = person === 'You' ? 'Your' : `${person}'s`
  const signature = !skipped && sig && sig.length > 40 ? sig : !skipped && who && who.length > 40 ? who : undefined
  const base =
    kind === 'start'
      ? 'Circle started'
      : kind === 'pay'
        ? `${person} paid their turn`
        : kind === 'close'
          ? `Round ${Number(who) + 1} closed, pot paid out`
          : kind === 'seal'
            ? `${possessive} seat sealed, notch written`
            : kind === 'release-vouch'
              ? `Vouch for ${person} released`
              : action
  return { signature, text: skipped ? `${base} (not yet)` : base }
}
