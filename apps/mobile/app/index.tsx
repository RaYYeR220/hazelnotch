import { SeekerConnectButton } from '@solana-mobile/seeker-connect-react-native'
import { address } from '@solana/kit'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Body, Button, Card, Heading, Notice, Row, Screen, Small, Title } from '@/components/ui'
import { explorer } from '@/constants/app-config'
import { theme } from '@/constants/theme'
import { api, ApiError } from '@/features/hazelnotch/api'
import { balances } from '@/features/hazelnotch/chain'
import { countdown, money, short, sol } from '@/features/hazelnotch/format'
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
    <SafeAreaView edges={['top']} style={styles.top}>
      <Screen>
        <Row>
          <Title>Hazelnotch</Title>
          <Small>devnet</Small>
        </Row>
        <Body muted>Keep your turn. Every kept turn is a notch, and notches move you up the pot.</Body>

        {account && wallet ? (
          <Card>
            <Row>
              <Heading>{short(wallet, 6)}</Heading>
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => void disconnect().catch(console.warn)}>
                <Small>Disconnect</Small>
              </Pressable>
            </Row>
            <Body>
              {funds.data
                ? `${funds.data.usd === null ? '$0.00' : money(funds.data.usd)} test dollars · ${sol(funds.data.sol)}`
                : funds.isError
                  ? "Couldn't read balances"
                  : 'Reading balances…'}
            </Body>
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
          <Heading>Try a circle now</Heading>
          <Body muted>
            Four members are waiting in a five-seat circle with 20-second rounds. Take the last seat, pay each turn
            before the clock runs out, and walk away with a notch.
          </Body>
          <Button
            disabled={!account}
            loading={busy === 'demo'}
            onPress={() => void runDemo()}
            title={account ? 'Run a demo circle' : 'Connect to run a demo circle'}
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

        <Row>
          <Heading>My circles</Heading>
          <Pressable accessibilityRole="button" hitSlop={12} onPress={() => router.push('/scan')}>
            <Body style={{ color: theme.color.accent }}>Scan invite</Body>
          </Pressable>
        </Row>
        {!account ? (
          <Body muted>Connect to see your circles.</Body>
        ) : circles.isPending ? (
          <Body muted>Looking for your seats on devnet…</Body>
        ) : circles.isError ? (
          <Notice text={`Couldn't load circles: ${formatError(circles.error)}`} tone="danger" />
        ) : circles.data && circles.data.length > 0 ? (
          circles.data.map((c) => (
            <Pressable
              accessibilityRole="button"
              key={c.address}
              onPress={() => router.push({ params: { id: c.address }, pathname: '/circle/[id]' })}
            >
              <Card>
                <Row>
                  <Heading>{c.name || short(c.address)}</Heading>
                  <Small>{c.status}</Small>
                </Row>
                <Small>
                  {c.joined}/{c.size} seats · {money(c.contribution)} a turn
                  {c.status === 'Active'
                    ? ` · round ${c.round + 1} of ${c.size} · ${
                        c.roundDeadline > now ? `due in ${countdown(Math.ceil(c.roundDeadline - now))}` : 'closing'
                      }`
                    : ''}
                </Small>
              </Card>
            </Pressable>
          ))
        ) : (
          <Body muted>No circles yet. Run a demo circle above, or scan a friend&apos;s invite.</Body>
        )}

        <View style={styles.actions}>
          <Button onPress={() => router.push('/notch')} title="My notch passport" variant="secondary" />
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/wallet-lab')}>
            <Small style={styles.center}>Wallet lab (developer)</Small>
          </Pressable>
        </View>
      </Screen>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  actions: { gap: theme.space.md },
  center: { textAlign: 'center' },
  top: { backgroundColor: theme.color.bg, flex: 1 },
})
