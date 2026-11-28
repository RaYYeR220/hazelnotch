import { Address } from '@solana/kit'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Share, StyleSheet, Text, View } from 'react-native'
import { QrCode } from '@/components/qr-code'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import {
  Body,
  Button,
  Card,
  Chip,
  Display,
  Divider,
  Heading,
  LinkText,
  Mono,
  Notches,
  Notice,
  Row,
  Screen,
  Small,
} from '@/components/ui'
import { circleLink, explorer } from '@/constants/app-config'
import { theme } from '@/constants/theme'
import type { SnapshotMember } from '@/features/hazelnotch/api'
import { parseCircleLink } from '@/features/hazelnotch/chain'
import { clock, describeAction, displayName, keptCount, money, seatNotches, short } from '@/features/hazelnotch/format'
import { useCircleActions } from '@/features/hazelnotch/use-circle-actions'
import { useCircleLive } from '@/features/hazelnotch/use-circle-live'
import { nowSeconds, useNow } from '@/features/hazelnotch/use-now'
import { scheduleDueReminderAt } from '@/features/reminders/reminders'
import { formatError } from '@/utils/format-error'

/** `round` ties a message to the round it was about, so it disappears when the next round starts. */
type Feedback = { text: string; tone?: 'muted' | 'success' | 'danger'; url?: string; round?: number } | null

const VOUCH_AMOUNT = 20_000_000n // $20
const UNSET = '11111111111111111111111111111111'

export default function CircleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const circle = useMemo(() => (id ? parseCircleLink(id) : null), [id])
  const { account } = useSeekerWallet()
  const me = account?.address
  const live = useCircleLive(circle)
  const actions = useCircleActions()
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [reminder, setReminder] = useState<Feedback>(null)
  // one vouch per (voucher, member): hide the button once this session has vouched
  const [vouched, setVouched] = useState<string[]>([])
  const now = useNow(1000)

  if (!circle) {
    return (
      <Screen>
        <Card>
          <Heading>Not a circle link</Heading>
          <Body muted>{id}</Body>
        </Card>
      </Screen>
    )
  }

  const snap = live.snapshot
  const nowChain = now + live.skew
  const contribution = snap ? BigInt(snap.contribution) : 0n
  const mine = snap?.members.find((m) => m.wallet === me) ?? null
  const myBit = snap ? 1 << snap.round : 0
  const names: Record<string, string> = {}
  snap?.members.forEach((m) => (names[m.wallet.slice(0, 4)] = displayName(m.wallet, m.name, me)))
  const recipient = snap && snap.status === 'Active' ? snap.order[snap.round] : undefined

  async function run(label: string, fn: () => Promise<string>, success: string, round?: number) {
    setBusy(label)
    setFeedback(null)
    try {
      const signature = await fn()
      setFeedback({
        round,
        text: success,
        tone: 'success',
        url: signature.length > 40 ? explorer.tx(signature) : undefined,
      })
      live.refresh()
    } catch (error) {
      setFeedback({ round, text: formatError(error), tone: 'danger' })
    } finally {
      setBusy(null)
    }
  }
  // Success and reminder lines expire with their round; errors stay until the next action.
  const current = (f: Feedback) =>
    f && (f.tone === 'danger' || f.round === undefined || f.round === snap?.round) ? f : null

  // Why "Keep this turn" is (not) available right now.
  let payBlocker: string | null = null
  if (snap && mine?.seat) {
    if (snap.status !== 'Active')
      payBlocker = snap.status === 'Forming' ? 'The circle has not started yet' : 'All rounds are done'
    else if (mine.seat.paidMask & myBit) payBlocker = 'Paid this round'
    else if (BigInt(mine.seat.holdback) >= contribution) payBlocker = 'Your held-back pot covers this round'
    else if (mine.seat.status === 'Defaulted') payBlocker = 'This seat has defaulted'
  }

  async function remindMe() {
    if (!snap) return
    // deadline − 5 s, converted from the chain's clock to this phone's clock
    const at = new Date((snap.roundDeadline - live.skew - 5) * 1000)
    const round = snap.round
    if (at.getTime() < nowSeconds() * 1000 + 2000) {
      setReminder({ round, text: 'Less than 5 seconds left in this round; pay now instead.', tone: 'danger' })
      return
    }
    try {
      await scheduleDueReminderAt({
        body: `${money(contribution)} is due in 5 seconds. Pay to keep your notch.`,
        date: at,
        title: `${snap.name || 'Your circle'}: round ${round + 1}`,
      })
      setReminder({ round, text: `Reminder set for ${at.toLocaleTimeString()}.`, tone: 'success' })
    } catch (error) {
      setReminder({ round, text: formatError(error), tone: 'danger' })
    }
  }

  const deadlineLeft = snap ? Math.ceil(snap.roundDeadline - nowChain) : 0
  const graceLeft = snap ? Math.ceil(snap.roundDeadline + snap.graceSecs - nowChain) : 0
  const payoutOrder: SnapshotMember[] = snap
    ? (snap.order.length ? snap.order : snap.members.map((m) => m.wallet))
        .map((w) => snap.members.find((m) => m.wallet === w))
        .filter((m): m is SnapshotMember => !!m)
    : []
  const paidThisRound = !!(mine?.seat && snap?.status === 'Active' && mine.seat.paidMask & myBit)
  const paidLate = paidThisRound && !!(mine?.seat && mine.seat.lateMask & myBit)

  return (
    <Screen>
      <Stack.Screen options={{ title: snap?.name || 'Circle' }} />

      {!snap ? (
        <Card>
          <Body muted>{live.error ? live.error : 'Reading the circle from devnet…'}</Body>
        </Card>
      ) : (
        <>
          <Card>
            <Row>
              <View style={styles.shrink}>
                <Text style={styles.name}>{snap.name || 'Circle'}</Text>
                <Mono>
                  {snap.size} × {money(contribution)} · {short(circle)}
                </Mono>
              </View>
              {snap.status === 'Active' ? (
                <Chip
                  label={deadlineLeft > 0 ? `turn ${snap.round + 1} due` : graceLeft > 0 ? 'grace' : 'closing'}
                  tone="due"
                />
              ) : snap.status === 'Closed' ? (
                <Chip label="Signed · SAS" tone="signed" />
              ) : (
                <Chip label={snap.status === 'Forming' ? 'Forming' : 'Sealing seats'} />
              )}
            </Row>
            {snap.status === 'Forming' ? (
              <View>
                <Small>Seats taken</Small>
                <Display>
                  {snap.joined}/{snap.size}
                </Display>
                <Small>It starts when the last seat fills.</Small>
              </View>
            ) : snap.status === 'Active' ? (
              <View>
                <Small>
                  Round {snap.round + 1} of {snap.size} · {money(contribution * BigInt(snap.size))} pot to{' '}
                  <Text style={{ color: theme.color.ink }}>
                    {recipient ? displayName(recipient, names[recipient.slice(0, 4)], me) : '…'}
                  </Text>
                </Small>
                <Display style={deadlineLeft > 0 && deadlineLeft <= 10 ? { color: theme.color.amber } : undefined}>
                  {deadlineLeft > 0 ? clock(deadlineLeft) : graceLeft > 0 ? clock(graceLeft) : '0:00'}
                </Display>
                <Small>
                  {deadlineLeft > 0
                    ? 'left to pay on time'
                    : graceLeft > 0
                      ? 'grace period: a payment now counts as late'
                      : 'closing the round…'}
                </Small>
              </View>
            ) : (
              <Body muted>
                {snap.status === 'Settling'
                  ? 'Last round closed. Sealing seats and writing notches…'
                  : 'Finished. Every seat is sealed and carries its notch.'}
              </Body>
            )}
            <Mono>
              reserve {money(snap.reserve)} · covered {money(snap.coveredTotal)} · defaults {snap.defaults}
              {live.source === 'chain' ? ' · read from chain, demo paused' : ''}
            </Mono>
          </Card>

          {mine?.seat ? (
            <Card>
              <Row>
                <Heading>Your seat{mine.seat.turn < snap.size ? ` · turn ${mine.seat.turn + 1}` : ''}</Heading>
                <Chip
                  label={mine.seat.status}
                  tone={
                    mine.seat.status === 'Defaulted' ? 'danger' : mine.seat.status === 'Sealed' ? 'signed' : 'neutral'
                  }
                />
              </Row>
              <Row>
                <Notches states={seatNotches(mine.seat, snap.size, snap.round, snap.status)} />
                <Mono>
                  {keptCount(mine.seat, snap.size)} of {snap.size} kept
                </Mono>
              </Row>
              <Mono>
                paid {money(mine.seat.paidTotal)} · up front {money(mine.seat.received)} · held back{' '}
                {money(mine.seat.holdback)}
              </Mono>
              {paidThisRound ? (
                <Button
                  disabled
                  onPress={() => {}}
                  title={paidLate ? 'Paid late this round' : 'Paid on time'}
                  variant="done"
                />
              ) : (
                <Button
                  disabled={!!payBlocker || !!busy}
                  loading={busy === 'pay'}
                  onPress={() =>
                    void run(
                      'pay',
                      () => actions.pay(circle),
                      deadlineLeft > 0
                        ? 'Turn paid. If it landed before the deadline, that is a kept turn on your notch.'
                        : 'Paid late: the circle is covered, but a late turn is not counted as kept.',
                      snap.round,
                    )
                  }
                  right={payBlocker ? undefined : money(contribution)}
                  title={payBlocker ?? (deadlineLeft > 0 ? 'Keep this turn' : 'Pay late')}
                />
              )}
              {snap.status === 'Active' && !paidThisRound && !payBlocker ? (
                <>
                  <Button
                    onPress={() => void remindMe()}
                    title="Remind me 5 s before the deadline"
                    variant="secondary"
                  />
                  {current(reminder) ? <Notice {...current(reminder)!} /> : null}
                  <Small style={styles.note}>
                    Skip this turn? Your held-back pot pays it first, then a friend&apos;s vouch, then the circle
                    reserve. The circle still gets paid, but the miss is written on your notch as a default and lowers
                    your credit line.
                  </Small>
                </>
              ) : null}
              {mine.seat.status === 'Sealed' && mine.seat.notch !== UNSET ? (
                <Notice
                  text="Sealed. Your notch for this circle is a SAS attestation."
                  tone="success"
                  url={explorer.address(mine.seat.notch)}
                />
              ) : null}
            </Card>
          ) : me && snap.status === 'Forming' && snap.joined < snap.size ? (
            <Card>
              <Heading>Take a seat</Heading>
              <Body muted>
                {snap.size - snap.joined} seat{snap.size - snap.joined === 1 ? '' : 's'} open. Joining is free; you pay{' '}
                {money(contribution)} each round once it starts.
              </Body>
              <Button
                disabled={!!busy}
                loading={busy === 'join'}
                onPress={() => void run('join', () => actions.join(circle), 'You joined the circle.')}
                title="Join this circle"
              />
            </Card>
          ) : !me ? (
            <Card>
              <Body muted>Connect a wallet on the home screen to join, pay or vouch.</Body>
            </Card>
          ) : null}

          {current(feedback) ? <Notice {...current(feedback)!} /> : null}

          <Card>
            <Heading>{snap.order.length ? 'Seats in payout order' : 'Members · order is set at start'}</Heading>
            {payoutOrder.map((m, i) => {
              const s = m.seat
              const isRecipient = recipient === m.wallet
              const paidNow = s && snap.status === 'Active' ? (s.paidMask & myBit) !== 0 : false
              const covered = s ? BigInt(s.holdback) >= contribution : false
              const canVouch = snap.status === 'Forming' && me && m.wallet !== me && !vouched.includes(m.wallet)
              return (
                <View key={m.wallet} style={styles.seat}>
                  {i > 0 ? <Divider /> : null}
                  <Row>
                    <Text style={[styles.seatName, isRecipient && { color: theme.color.jadeHi }]}>
                      {s && s.turn < snap.size ? `${s.turn + 1}   ` : ''}
                      {displayName(m.wallet, m.name, me)}
                      {isRecipient ? '  · pot this round' : ''}
                    </Text>
                    {s && snap.status === 'Active' ? (
                      <Chip
                        label={
                          paidNow
                            ? 'paid'
                            : covered
                              ? 'holdback covers'
                              : s.status === 'Defaulted'
                                ? 'defaulted'
                                : 'due'
                        }
                        tone={paidNow ? 'signed' : s.status === 'Defaulted' ? 'danger' : covered ? 'neutral' : 'due'}
                      />
                    ) : s ? (
                      <Chip
                        label={s.status}
                        tone={s.status === 'Sealed' ? 'signed' : s.status === 'Defaulted' ? 'danger' : 'neutral'}
                      />
                    ) : null}
                  </Row>
                  {s ? (
                    <Row>
                      <Notches height={22} states={seatNotches(s, snap.size, snap.round, snap.status)} />
                      <Mono style={styles.seatMeta}>
                        up front {money(s.received)} · held {money(s.holdback)}
                        {BigInt(s.vouchIn) > 0n ? ` · vouched ${money(s.vouchIn)}` : ''}
                        {'\n'}credit line {money(m.creditLine)}
                      </Mono>
                    </Row>
                  ) : null}
                  {canVouch ? (
                    <Button
                      disabled={!!busy}
                      loading={busy === `vouch:${m.wallet}`}
                      onPress={() =>
                        void run(
                          `vouch:${m.wallet}`,
                          async () => {
                            const signature = await actions.vouch(circle, m.wallet as Address, VOUCH_AMOUNT)
                            setVouched((prev) => [...prev, m.wallet])
                            return signature
                          },
                          `You vouched ${money(VOUCH_AMOUNT)} for ${displayName(m.wallet, m.name, me)}.`,
                        )
                      }
                      right={money(VOUCH_AMOUNT)}
                      title={`Vouch for ${displayName(m.wallet, m.name, me)}`}
                      variant="secondary"
                    />
                  ) : null}
                </View>
              )
            })}
            {snap.status === 'Forming' ? (
              <Small style={styles.note}>
                A vouch puts your money behind a member: if they skip a turn after taking the pot, it covers them; if
                they keep every turn, you get it back when the circle seals.
              </Small>
            ) : null}
          </Card>

          <Card>
            <Heading>Invite a friend</Heading>
            <Small>Scan to open this circle in Hazelnotch and join or vouch.</Small>
            <View style={styles.qr}>
              <QrCode value={circleLink(circle)} />
            </View>
            <Button
              onPress={() => void Share.share({ message: circleLink(circle) })}
              title="Share circle link"
              variant="secondary"
            />
            <LinkText url={explorer.address(circle)}>Circle {short(circle)} on explorer ↗</LinkText>
          </Card>

          {live.activity.length ? (
            <Card>
              <Heading>What just happened</Heading>
              {live.activity.slice(0, 8).map((a, i) => {
                const { signature, text } = describeAction(a, names)
                return <Notice key={`${a}-${i}`} text={text} url={signature ? explorer.tx(signature) : undefined} />
              })}
            </Card>
          ) : null}

          {snap.status === 'Closed' || mine?.seat?.status === 'Sealed' ? (
            <Button onPress={() => router.push('/notch')} title="See my notch passport" />
          ) : null}
        </>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  name: { color: theme.color.ink, fontFamily: theme.font.medium, fontSize: 17 },
  note: { color: theme.color.ink3 },
  qr: { alignItems: 'center', paddingVertical: theme.space.sm },
  seat: { gap: theme.space.sm },
  seatMeta: { flexShrink: 1, textAlign: 'right' },
  seatName: { color: theme.color.ink, flexShrink: 1, fontFamily: theme.font.medium, fontSize: 15 },
  shrink: { flexShrink: 1 },
})
