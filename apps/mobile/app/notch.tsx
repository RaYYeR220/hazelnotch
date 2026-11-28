import { splitPot } from '@hazelnotch/sdk'
import { useQuery } from '@tanstack/react-query'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import {
  Body,
  Card,
  Chip,
  Display,
  Divider,
  Heading,
  Mark,
  Mono,
  Notches,
  NotchState,
  Notice,
  PotMeter,
  Row,
  Screen,
  Small,
} from '@/components/ui'
import { explorer } from '@/constants/app-config'
import { theme } from '@/constants/theme'
import { ApiNotch } from '@/features/hazelnotch/api'
import { loadConfig } from '@/features/hazelnotch/chain'
import { money, short } from '@/features/hazelnotch/format'
import { useNotches } from '@/features/hazelnotch/queries'
import { useNow } from '@/features/hazelnotch/use-now'
import { SgtStatus } from '@/features/seeker/sgt-status'
import { formatError } from '@/utils/format-error'

const USD = 1_000_000n
const EXAMPLE = { contribution: 20n * USD, size: 5 }

/** Ticks for one sealed seat: kept turns in ink, the rest red if the seat defaulted, else ink2. */
function notchStates(n: ApiNotch, now: number): NotchState[] {
  // a notch sealed in the last 15 minutes shows its last kept tick in jade: freshly cut
  const fresh = n.sealedAt > 0 && now - n.sealedAt < 15 * 60
  return Array.from({ length: Math.max(n.turnsDue, 1) }, (_, i) =>
    i < n.turnsKept ? (fresh && i === n.turnsKept - 1 ? 'fresh' : 'kept') : n.defaulted ? 'missed' : 'late',
  )
}

// The notch passport: every program-signed record (a Solana Attestation Service attestation, one per
// sealed seat) for this wallet, the credit line they add up to, and what that line buys up front.
export default function NotchScreen() {
  const { account } = useSeekerWallet()
  const wallet = account?.address
  const passport = useNotches(wallet)
  const config = useQuery({ queryFn: loadConfig, queryKey: ['config'], staleTime: Infinity })
  const now = useNow(30_000)

  if (!wallet) {
    return (
      <Screen>
        <Card>
          <Heading>Not connected</Heading>
          <Body muted>Connect a wallet on the home screen to see your notches.</Body>
        </Card>
      </Screen>
    )
  }

  const data = passport.data
  const feeBps = config.data?.feeBps ?? 0
  const ratio = config.data ? config.data.creditRatioBps / 100 : 50
  const pot = EXAMPLE.contribution * BigInt(EXAMPLE.size)
  const split = (availableCredit: bigint) =>
    splitPot({
      availableCredit,
      contribution: EXAMPLE.contribution,
      feeBps,
      pot,
      round: 0,
      size: EXAMPLE.size,
      vouchFree: 0n,
    })
  const next = split(data ? BigInt(data.creditAvailable) : 0n)
  const newcomer = split(0n)

  return (
    <Screen>
      <Card>
        <View style={styles.head}>
          <View style={styles.avatar}>
            <Mark size={16} />
          </View>
          <View style={styles.grow}>
            <Text style={styles.headTitle}>Notch passport</Text>
            <Mono>{short(wallet, 4)}</Mono>
          </View>
          <Chip label="devnet" tone="live" />
        </View>

        <Row style={styles.credit}>
          <View>
            <Small>Credit line</Small>
            <Display size={56}>{data ? money(data.creditLine).replace(/\.00$/, '') : '…'}</Display>
          </View>
          <Text style={styles.creditNote}>
            {ratio}% of what you&apos;ve{'\n'}paid on time
          </Text>
        </Row>

        {passport.isPending ? (
          <Small>Reading your notches from the Solana Attestation Service…</Small>
        ) : passport.isError ? (
          <Notice text={formatError(passport.error)} tone="danger" />
        ) : data ? (
          <Mono>
            {data.summary.circles} circle{data.summary.circles === 1 ? '' : 's'} · {data.summary.turnsKept} of{' '}
            {data.summary.turnsDue} turns kept · {data.summary.defaults} default{data.summary.defaults === 1 ? '' : 's'}{' '}
            · paid {money(data.summary.paid)}
            {data.source === 'chain' ? ' · read from chain' : ''}
          </Mono>
        ) : null}

        <View style={styles.rows}>
          {data && data.notches.length === 0 ? (
            <View style={styles.row}>
              <Small>No notches yet. Finish a circle and each sealed seat writes one here.</Small>
            </View>
          ) : null}
          {data?.notches.map((n) => (
            <View key={n.address} style={styles.row}>
              <Row>
                <View style={styles.shrink}>
                  <Text style={styles.rowName}>circle {short(n.circle)}</Text>
                  <Small style={{ color: theme.color.ink3 }}>
                    paid {money(n.paid)} · {(n.upfrontBps / 100).toFixed(0)}% up front
                    {n.sealedAt ? ` · ${new Date(n.sealedAt * 1000).toLocaleDateString()}` : ''}
                  </Small>
                </View>
                <Chip
                  label={n.defaulted ? 'Default · SAS' : 'Signed · SAS'}
                  onPress={() => void Linking.openURL(explorer.address(n.address))}
                  tone={n.defaulted ? 'danger' : 'signed'}
                />
              </Row>
              <Row>
                <Notches states={notchStates(n, now)} />
                <Mono>
                  {n.turnsKept} of {n.turnsDue} kept
                </Mono>
              </Row>
            </View>
          ))}
        </View>

        <View style={styles.next}>
          <Row>
            <Small>
              <Text style={{ color: theme.color.ink, fontFamily: theme.font.medium }}>Your next pot</Text> · turn 1 of a{' '}
              {money(pot).replace(/\.00$/, '')} circle
            </Small>
          </Row>
          <PotMeter fee={next.fee} holdback={next.holdback} upfront={next.upfront} />
          <View style={styles.legend}>
            <View>
              <Text style={[styles.legendValue, { color: theme.color.jadeHi }]}>{money(next.upfront)}</Text>
              <Small style={styles.legendLabel}>up front</Small>
            </View>
            <View style={styles.shrink}>
              <Text style={styles.legendValue}>{money(next.holdback)}</Text>
              <Small style={styles.legendLabel}>held back, pays your coming turns</Small>
            </View>
            <View style={styles.right}>
              <Text style={styles.legendValue}>{money(next.fee)}</Text>
              <Small style={styles.legendLabel}>reserve</Small>
            </View>
          </View>
          <Small style={{ color: theme.color.ink3 }}>
            {next.upfront > newcomer.upfront
              ? `A newcomer gets ${money(newcomer.upfront)} up front: your notches are worth ${money(next.upfront - newcomer.upfront)} more today.`
              : `That is what a newcomer gets too. Each $20 kept on time adds to your credit line once the circle seals.`}
          </Small>
        </View>

        <Divider />
        <SgtStatus owner={wallet} />
      </Card>
    </Screen>
  )
}

const styles = StyleSheet.create({
  avatar: {
    alignItems: 'center',
    borderColor: theme.color.line2,
    borderRadius: 17,
    borderWidth: 1,
    height: 34,
    justifyContent: 'center',
    width: 34,
  },
  credit: { alignItems: 'flex-end', marginTop: theme.space.sm },
  creditNote: {
    color: theme.color.ink3,
    fontFamily: theme.font.regular,
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: 'right',
  },
  head: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  grow: { flex: 1 },
  headTitle: { color: theme.color.ink, fontFamily: theme.font.medium, fontSize: 15 },
  legend: { flexDirection: 'row', gap: 16 },
  legendLabel: { color: theme.color.ink3, fontSize: 12.5 },
  legendValue: { color: theme.color.ink, fontFamily: theme.font.medium, fontSize: 20, letterSpacing: -0.4 },
  next: { gap: theme.space.md, marginTop: theme.space.sm },
  right: { alignItems: 'flex-end', marginLeft: 'auto' },
  row: { borderBottomColor: theme.color.line, borderBottomWidth: 1, gap: theme.space.md, paddingVertical: 14 },
  rowName: { color: theme.color.ink, fontFamily: theme.font.medium, fontSize: 15 },
  rows: { borderTopColor: theme.color.line, borderTopWidth: 1 },
  shrink: { flexShrink: 1 },
})
