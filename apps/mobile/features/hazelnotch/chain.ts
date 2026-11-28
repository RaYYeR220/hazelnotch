import {
  availableCredit,
  CircleStatus,
  configPda,
  creditLine,
  fetchAllMaybeCircle,
  fetchAllMaybeMember,
  fetchAllMaybeSeat,
  fetchConfig,
  fetchMaybeCircle,
  fetchMaybeMember,
  fetchMaybeSeat,
  fetchMaybeVouch,
  fetchNotches,
  memberPda,
  PROGRAM_ID,
  readName,
  SEAT_DISCRIMINATOR,
  seatPda,
  SeatStatus,
  summarize,
  tokenAccount,
  vouchPda,
  type Circle,
  type Config,
} from '@hazelnotch/sdk'
import {
  Address,
  address,
  Base58EncodedBytes,
  createSolanaRpc,
  getAddressDecoder,
  getBase58Decoder,
  getBase64Encoder,
} from '@solana/kit'
import { AppConfig, Deployment } from '@/constants/app-config'
import type { CircleSnapshot, CircleStatusName, NotchesResponse, SeatStatusName } from './api'

export const rpc = createSolanaRpc(AppConfig.rpcUrl)

let configCache: Promise<Config> | null = null
/** Program config (fee, credit ratio...). Changes rarely, so it is read once per app run. */
export function loadConfig(): Promise<Config> {
  configCache ??= (async () => (await fetchConfig(rpc, await configPda())).data)().catch((error) => {
    configCache = null
    throw error
  })
  return configCache
}

export async function loadCircle(circle: Address): Promise<Circle | null> {
  const account = await fetchMaybeCircle(rpc, circle)
  return account.exists ? account.data : null
}

export async function seatExists(circle: Address, member: Address) {
  return (await fetchMaybeSeat(rpc, await seatPda(circle, member))).exists
}

export async function paidRound(circle: Address, member: Address, round: number) {
  const seat = await fetchMaybeSeat(rpc, await seatPda(circle, member))
  return seat.exists && (seat.data.paidMask & (1 << round)) !== 0
}

export async function vouchExists(circle: Address, voucher: Address, vouchee: Address) {
  return (await fetchMaybeVouch(rpc, await vouchPda(circle, voucher, vouchee))).exists
}

/**
 * Circles where `wallet` holds a seat: getProgramAccounts on the program, Seat accounts (by size and
 * discriminator) whose `member` (offset 40) is this wallet. Only the `circle` field (offset 8) is fetched.
 */
export async function findMyCircles(wallet: Address): Promise<Address[]> {
  const accounts = await rpc
    .getProgramAccounts(PROGRAM_ID, {
      dataSlice: { length: 32, offset: 8 },
      encoding: 'base64',
      filters: [
        { dataSize: 219n },
        {
          memcmp: {
            bytes: getBase58Decoder().decode(SEAT_DISCRIMINATOR) as Base58EncodedBytes,
            encoding: 'base58',
            offset: 0n,
          },
        },
        { memcmp: { bytes: wallet as unknown as Base58EncodedBytes, encoding: 'base58', offset: 40n } },
      ],
    })
    .send()
  const b64 = getBase64Encoder()
  const decoder = getAddressDecoder()
  return accounts.map((a) => decoder.decode(b64.encode(a.account.data[0])))
}

export interface CircleSummary {
  address: Address
  name: string
  status: CircleStatusName
  round: number
  size: number
  joined: number
  contribution: bigint
  roundDeadline: number
}

export async function summarizeCircles(addresses: Address[]): Promise<CircleSummary[]> {
  if (addresses.length === 0) return []
  const accounts = await fetchAllMaybeCircle(rpc, addresses)
  return accounts.flatMap((a) =>
    a.exists
      ? [
          {
            address: a.address,
            contribution: a.data.contribution,
            joined: a.data.joined,
            name: readName(a.data.name),
            round: a.data.round,
            roundDeadline: Number(a.data.roundDeadline),
            size: a.data.size,
            status: CircleStatus[a.data.status] as CircleStatusName,
          },
        ]
      : [],
  )
}

export async function balances(wallet: Address): Promise<{ sol: bigint; usd: bigint | null }> {
  const ata = await tokenAccount(wallet, Deployment.testUsdMint)
  const [sol, usd] = await Promise.all([
    rpc.getBalance(wallet, { commitment: 'confirmed' }).send(),
    rpc
      .getTokenAccountBalance(ata, { commitment: 'confirmed' })
      .send()
      .then((r) => BigInt(r.value.amount))
      .catch(() => null),
  ])
  return { sol: sol.value, usd }
}

const s = (v: bigint) => v.toString()

/** The same shape the server's /api/circle returns, read straight from the chain (no display names). */
export async function chainSnapshot(circle: Address): Promise<CircleSnapshot | null> {
  const [c, cfg] = await Promise.all([loadCircle(circle), loadConfig()])
  if (!c) return null
  const wallets = c.members.slice(0, c.joined) as Address[]
  const [seats, records] = await Promise.all([
    fetchAllMaybeSeat(rpc, await Promise.all(wallets.map((w) => seatPda(circle, w)))),
    fetchAllMaybeMember(rpc, await Promise.all(wallets.map((w) => memberPda(w)))),
  ])
  return {
    address: circle,
    contribution: s(c.contribution),
    coveredTotal: s(c.coveredTotal),
    defaults: c.defaults,
    feeBps: cfg.feeBps,
    graceSecs: Number(cfg.graceSecs),
    host: c.host,
    joined: c.joined,
    members: wallets.map((w, i) => {
      const seat = seats[i].exists ? seats[i].data : null
      const record = records[i].exists ? records[i].data : null
      const line = record ? creditLine(record.paidOnTime, record.defaultedAmount, cfg) : 0n
      return {
        creditAvailable: s(record ? availableCredit(line, record.creditInUse) : 0n),
        creditLine: s(line),
        name: null,
        record: record && {
          circlesCompleted: record.circlesCompleted,
          creditInUse: s(record.creditInUse),
          defaults: record.defaults,
          notches: record.notches,
          paidOnTime: s(record.paidOnTime),
          turnsKept: record.turnsKept,
        },
        seat: seat && {
          creditUsed: s(seat.creditUsed),
          defaulted: seat.defaulted,
          holdback: s(seat.holdback),
          lateMask: seat.lateMask,
          missedMask: seat.missedMask,
          notch: seat.notch,
          paidMask: seat.paidMask,
          paidTotal: s(seat.paidTotal),
          pot: s(seat.pot),
          received: s(seat.received),
          status: SeatStatus[seat.status] as SeatStatusName,
          turn: seat.turn,
          vouchIn: s(seat.vouchIn),
          vouchUsed: s(seat.vouchUsed),
        },
        wallet: w,
      }
    }),
    mint: c.mint,
    name: readName(c.name),
    now: Math.floor(Date.now() / 1000),
    order: (c.order.slice(0, c.size) as string[]).filter((a) => a !== '11111111111111111111111111111111'),
    paidOutTotal: s(c.paidOutTotal),
    periodSecs: Number(c.periodSecs),
    reserve: s(c.reserve),
    round: c.round,
    roundCollected: s(c.roundCollected),
    roundDeadline: Number(c.roundDeadline),
    shortfallTotal: s(c.shortfallTotal),
    size: c.size,
    status: CircleStatus[c.status] as CircleStatusName,
    vault: c.vault,
    vouchTotal: s(c.vouchTotal),
  }
}

/** The /api/notches response, read straight from SAS and the member record. */
export async function chainNotches(wallet: Address): Promise<NotchesResponse> {
  const [notches, cfg, record] = await Promise.all([
    fetchNotches(rpc, wallet, { attester: Deployment.attester, schema: Deployment.sasSchema }),
    loadConfig(),
    fetchMaybeMember(rpc, await memberPda(wallet)),
  ])
  const r = record.exists ? record.data : null
  const line = r ? creditLine(r.paidOnTime, r.defaultedAmount, cfg) : 0n
  const summary = summarize(notches)
  return {
    creditAvailable: s(r ? availableCredit(line, r.creditInUse) : 0n),
    creditLine: s(line),
    notches: notches.map((n) => ({ ...n, creditLine: s(n.creditLine), paid: s(n.paid) })),
    summary: { ...summary, creditLine: s(summary.creditLine), paid: s(summary.paid) },
    wallet,
  }
}

/** Accepts hazelnotch://circle/<address>, any URL ending in /circle/<address>, or a bare address. */
export function parseCircleLink(text: string): Address | null {
  const trimmed = text.trim()
  const match = /circle\/([1-9A-HJ-NP-Za-km-z]{32,44})/.exec(trimmed)
  const candidate = match ? match[1] : trimmed
  try {
    return address(candidate)
  } catch {
    return null
  }
}
