import { SeekerConnectButton } from '@solana-mobile/seeker-connect-react-native'
import { address } from '@solana/kit'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import {
  Body,
  Button,
  Card,
  Chip,
  Display,
  Heading,
  Mark,
  Mono,
  Notice,
  Row,
  Screen,
  Small,
  Title,
} from '@/components/ui'
import { explorer } from '@/constants/app-config'
import { theme } from '@/constants/theme'
import { api, ApiError } from '@/features/hazelnotch/api'
import { balances } from '@/features/hazelnotch/chain'
import { clock, money, short, sol } from '@/features/hazelnotch/format'
import { useBalances, useMyCircles } from '@/features/hazelnotch/queries'
import { faucetDone, markFaucetDone, saveDemoPlan } from '@/features/hazelnotch/store'
import { useCircleActions } from '@/features/hazelnotch/use-circle-actions'
import { useNow } from '@/features/hazelnotch/use-now'
import { SgtStatus } from '@/features/seeker/sgt-status'
import { formatError } from '@/utils/format-error'

type Feedback = { text: string; tone?: 'muted' | 'success' | 'danger'; url?: string } | null

// Home: connect through Seeker Connect (Mobile Wallet Adapter underneath), get test funds, run a demo
// circle, and list the circles this wallet sits in.
export default function HomeScreen() {
  const { account, connect, disconnect } = useSeekerWallet()
  const wallet = account?.address
  const router = useRouter()
  const queryClient = useQueryClient()
  const funds = useBalances(wallet)
  const circles = useMyCircles(wallet)
  const actions = useCircleActions()
  const [faucet, setFaucet] = useState<Feedback>(null)
  const [demo, setDemo] = useState<Feedback>(null)
  const [demoCircle, setDemoCircle] = useState<string | null>(null)
  const [busy, setBusy] = useState<'faucet' | 'demo' | null>(null)
  const now = useNow(5000)

  async function topUp(manual: boolean) {
    if (!wallet) return
    setBusy('faucet')
    setFaucet({ text: 'Asking the devnet faucet for SOL and test dollars…' })
    try {
      const { signature } = await api.faucet(wallet)
      await markFaucetDone(wallet)
      setFaucet(
        signature
          ? { text: 'Topped up with devnet SOL and test dollars.', tone: 'success', url: explorer.tx(signature) }
          : { text: 'This wallet already has enough test funds.', tone: 'muted' },
      )
      void queryClient.invalidateQueries({ queryKey: ['balances'] })
    } catch (error) {
      const limited = error instanceof ApiError && error.status === 429
      setFaucet(limited && !manual ? null : { text: formatError(error), tone: 'danger' })
    } finally {
      setBusy(null)
    }
  }

  // First connect: top the wallet up once so it can pay fees and contributions.
  useEffect(() => {
    if (!wallet) return
    let cancelled = false
    void faucetDone(wallet).then((done) => {
      if (!done && !cancelled) void topUp(false)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet])

  async function runDemo() {
    if (!wallet) return
    setBusy('demo')
    setDemoCircle(null)
    try {
      const { sol: lamports } = await balances(wallet)
      if (lamports < 10_000_000n) {
        setDemo({ text: 'Getting devnet SOL for fees first…' })
        await api.faucet(wallet).catch(() => null)
      }
      setDemo({ text: 'Setting up a five-seat circle on devnet with four members… (about 20 s)' })
      const plan = await api.newDemo()
      await saveDemoPlan(plan)
      setDemoCircle(plan.circle)
      setDemo({ text: 'Circle ready with one open seat. Approve the join in your wallet.' })
      const signature = await actions.join(address(plan.circle))
      setDemo({ text: 'You took the last seat.', tone: 'success', url: explorer.tx(signature) })
      router.push({ params: { id: plan.circle }, pathname: '/circle/[id]' })
    } catch (error) {
      setDemo({ text: formatError(error), tone: 'danger' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']}>
      <Row>
        <View style={styles.brand}>
          <Mark size={22} />
          <Text style={styles.brandText}>Hazelnotch</Text>
        </View>
        <Chip label="devnet" tone="live" />
      </Row>

      <View style={styles.hero}>
        <Chip label="Notch passport" tone="signed" />
        <Title>
          Your good name, <Text style={{ color: theme.color.ink3 }}>in every circle.</Text>
        </Title>
        <Body muted>
          Pay on time and Hazelnotch signs a notch for every kept turn on Solana. Your notches come with you.
        </Body>
      </View>

      {account && wallet ? (
        <Card>
          <Row>
            <View style={styles.who}>
              <View style={styles.avatar}>
                <Mark size={16} />
              </View>
              <View>
                <Text style={styles.whoTitle}>Wallet</Text>
                <Mono>{short(wallet, 4)}</Mono>
              </View>
            </View>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={() => void disconnect().catch(console.warn)}>
              <Small>Disconnect</Small>
            </Pressable>
          </Row>
          <View>
            <Small>Test dollars</Small>
            <Display size={44}>
              {funds.data ? (funds.data.usd === null ? '$0.00' : money(funds.data.usd)) : funds.isError ? '—' : '…'}
            </Display>
            <Mono>{funds.data ? sol(funds.data.sol) : ' '}</Mono>
          </View>
          <SgtStatus owner={wallet} />
          {faucet ? <Notice {...faucet} /> : null}
          <Button
            loading={busy === 'faucet'}
            onPress={() => void topUp(true)}
            title="Top up test dollars"
            variant="secondary"
          />
        </Card>
      ) : (
        <Card>
          <Heading>Connect your wallet</Heading>
          <Body muted>Seeker Connect on a Seeker, or any Mobile Wallet Adapter wallet elsewhere.</Body>
          {/* No testID here: seeker-connect-react-native 0.2.0 keeps its props in view.tag, and RN's
              testID setter overwrites view.tag with the string, so any prop applied after it (theme,
              enabled, variant) crashes with ClassCastException. Put testIDs on a wrapping View. */}
          <SeekerConnectButton onPress={() => connect().catch(console.warn)} style={{ height: 56 }} theme="dark" />
        </Card>
      )}

      <Card>
        <Heading>Run a demo circle</Heading>
        <Body muted>
          Four members are waiting in a five-seat circle with 45-second rounds. Take the last seat, keep every turn, and
          walk away with a notch.
        </Body>
        <Button
          disabled={!account}
          loading={busy === 'demo'}
          onPress={() => void runDemo()}
          title={account ? 'Run a circle' : 'Connect to run a circle'}
        />
        {demo ? <Notice {...demo} /> : null}
        {demoCircle && demo?.tone === 'danger' ? (
          <Button
            onPress={() => router.push({ params: { id: demoCircle }, pathname: '/circle/[id]' })}
            title="Open the circle anyway"
            variant="secondary"
          />
        ) : null}
      </Card>

      <Row style={styles.section}>
        <Heading>My circles</Heading>
        <Pressable accessibilityRole="button" hitSlop={12} onPress={() => router.push('/scan')}>
          <Small style={{ color: theme.color.jadeHi }}>Scan an invite</Small>
        </Pressable>
      </Row>
      {!account ? (
        <Small>Connect to see your circles.</Small>
      ) : circles.isPending ? (
        <Small>Looking for your seats on devnet…</Small>
      ) : circles.isError ? (
        <Notice text={`Couldn't load circles: ${formatError(circles.error)}`} tone="danger" />
      ) : circles.data && circles.data.length > 0 ? (
        circles.data.map((c) => (
          <Pressable
            accessibilityRole="button"
            key={c.address}
            onPress={() => router.push({ params: { id: c.address }, pathname: '/circle/[id]' })}
          >
            <Card small>
              <Row>
                <Text style={styles.circleName}>{c.name || short(c.address)}</Text>
                {c.status === 'Active' ? (
                  <Chip
                    label={
                      c.roundDeadline > now
                        ? `turn ${c.round + 1} due · ${clock(Math.ceil(c.roundDeadline - now))}`
                        : `turn ${c.round + 1} closing`
                    }
                    tone="due"
                  />
                ) : c.status === 'Closed' ? (
                  <Chip label="Sealed · SAS" tone="signed" />
                ) : (
                  <Chip label={c.status === 'Forming' ? `Forming · ${c.joined}/${c.size}` : 'Sealing'} />
                )}
              </Row>
              <Small>
                {c.size} × {money(c.contribution)}
                {c.status === 'Active' ? ` · round ${c.round + 1} of ${c.size}` : ''}
              </Small>
            </Card>
          </Pressable>
        ))
      ) : (
        <Small>No circles yet. Run a demo circle above, or scan a friend&apos;s invite.</Small>
      )}

      <View style={styles.actions}>
        <Button onPress={() => router.push('/notch')} title="My notch passport" variant="secondary" />
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/wallet-lab')}>
          <Small style={styles.center}>Wallet lab (developer)</Small>
        </Pressable>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  actions: { gap: theme.space.md, marginTop: theme.space.sm },
  avatar: {
    alignItems: 'center',
    borderColor: theme.color.line2,
    borderRadius: 17,
    borderWidth: 1,
    height: 34,
    justifyContent: 'center',
    width: 34,
  },
  brand: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  brandText: { color: theme.color.ink, fontFamily: theme.font.bold, fontSize: 18, letterSpacing: -0.36 },
  center: { textAlign: 'center' },
  circleName: { color: theme.color.ink, flexShrink: 1, fontFamily: theme.font.medium, fontSize: 15 },
  hero: { gap: theme.space.md, paddingVertical: theme.space.md },
  section: { marginTop: theme.space.sm },
  who: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  whoTitle: { color: theme.color.ink, fontFamily: theme.font.medium, fontSize: 15 },
})
