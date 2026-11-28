import { AppConfig } from '@/constants/app-config'

// The web app's API (apps/web/src/app/api). It holds the demo bots and the devnet faucet. Every bigint is
// serialized as a decimal string; use BigInt() before doing arithmetic.

export type SeatStatusName = 'Waiting' | 'Received' | 'Defaulted' | 'Sealed'
export type CircleStatusName = 'Forming' | 'Active' | 'Settling' | 'Closed'

export interface SnapshotSeat {
  turn: number
  status: SeatStatusName
  defaulted: boolean
  paidMask: number
  lateMask: number
  missedMask: number
  holdback: string
  creditUsed: string
  vouchIn: string
  vouchUsed: string
  pot: string
  received: string
  paidTotal: string
  notch: string
}

export interface SnapshotMember {
  wallet: string
  name: string | null
  seat: SnapshotSeat | null
  record: {
    circlesCompleted: number
    turnsKept: number
    defaults: number
    paidOnTime: string
    notches: number
    creditInUse: string
  } | null
  creditLine: string
  creditAvailable: string
}

export interface CircleSnapshot {
  address: string
  name: string
  status: CircleStatusName
  round: number
  size: number
  joined: number
  contribution: string
  periodSecs: number
  roundDeadline: number
  graceSecs: number
  /** Server clock (unix seconds) when the snapshot was taken. */
  now: number
  host: string
  mint: string
  vault: string
  reserve: string
  paidOutTotal: string
  coveredTotal: string
  shortfallTotal: string
  defaults: number
  vouchTotal: string
  roundCollected: string
  /** Wallets in payout order; empty while the circle is forming. */
  order: string[]
  feeBps: number
  members: SnapshotMember[]
}

export interface TickResponse {
  status: CircleStatusName
  round: number
  actions: string[]
  snapshot: CircleSnapshot | null
}

export interface DemoPlan {
  circle: string
  host: string
  walker: string
  voucher: string
}

export interface ApiNotch {
  address: string
  seat: string
  subject: string
  circle: string
  turnsKept: number
  turnsDue: number
  paid: string
  creditLine: string
  upfrontBps: number
  defaulted: boolean
  sealedAt: number
}

export interface NotchesResponse {
  wallet: string
  summary: {
    circles: number
    turnsKept: number
    turnsDue: number
    defaults: number
    paid: string
    creditLine: string
    onTimeRate: number
  }
  notches: ApiNotch[]
  creditLine: string
  creditAvailable: string
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

async function call<T>(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 30_000)
  try {
    const response = await fetch(`${AppConfig.apiUrl}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
      signal: controller.signal,
    })
    const body = (await response.json().catch(() => ({}))) as T & { error?: string }
    if (!response.ok) throw new ApiError(body.error ?? `HTTP ${response.status}`, response.status)
    return body
  } catch (error) {
    if (error instanceof ApiError) throw error
    const reason = (error as Error)?.name === 'AbortError' ? 'timed out' : String((error as Error)?.message ?? error)
    throw new ApiError(`Can't reach the Hazelnotch server (${AppConfig.apiUrl}): ${reason}`, 0)
  } finally {
    clearTimeout(timer)
  }
}

const post = <T>(path: string, body: unknown, timeoutMs?: number) =>
  call<T>(path, { body: JSON.stringify(body), method: 'POST', timeoutMs })

export const api = {
  /** Devnet SOL for fees and $200 of test dollars. `signature` is null when the wallet already has enough. */
  faucet: (wallet: string) => post<{ signature: string | null }>('/api/faucet', { wallet }, 60_000),
  /** A fresh five-seat demo circle with one open seat; takes a few transactions on the server. */
  newDemo: () => post<DemoPlan>('/api/demo/new', { periodSecs: 45 }, 120_000),
  /** Advances the circle as far as the rules allow (bot turns, closes, seals) and returns a snapshot. */
  tick: (circle: string, walker?: string) => post<TickResponse>('/api/demo/tick', { circle, walker }, 60_000),
  circle: (circle: string) => call<CircleSnapshot>(`/api/circle/${circle}`),
  notches: (wallet: string) => call<NotchesResponse>(`/api/notches/${wallet}`),
}
