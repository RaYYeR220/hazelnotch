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

/** 74 -> "1:14" */
export function clock(seconds: number) {
  const t = Math.max(0, Math.floor(seconds))
  return `${Math.floor(t / 60)}:${(t % 60).toString().padStart(2, '0')}`
}

type NotchState = 'kept' | 'fresh' | 'late' | 'empty' | 'missed'

/**
 * One tick per round of a seat: kept (paid on time), fresh (paid on time this round), late (paid late
 * or covered by holdback), missed, or empty (not due yet / due now and unpaid).
 */
export function seatNotches(
  seat: { paidMask: number; lateMask: number; missedMask: number },
  size: number,
  round: number,
  status: string,
): NotchState[] {
  const finished = status === 'Settling' || status === 'Closed'
  return Array.from({ length: size }, (_, r) => {
    const bit = 1 << r
    if (seat.missedMask & bit) return 'missed'
    if (seat.paidMask & bit) {
      if (seat.lateMask & bit) return 'late'
      return status === 'Active' && r === round ? 'fresh' : 'kept'
    }
    if (status === 'Forming' || (!finished && r >= round)) return 'empty'
    return 'late' // a past round neither paid nor missed: the holdback covered it
  })
}

export const keptCount = (seat: { paidMask: number; lateMask: number }, size: number) =>
  Array.from({ length: size }, (_, r) => 1 << r).filter((b) => seat.paidMask & b && !(seat.lateMask & b)).length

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
