import { splitPot } from '@hazelnotch/sdk'
import { useQuery } from '@tanstack/react-query'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Body, Card, Divider, Heading, LinkText, Notice, Row, Screen, Small } from '@/components/ui'
import { explorer } from '@/constants/app-config'
import { loadConfig } from '@/features/hazelnotch/chain'
import { money, short } from '@/features/hazelnotch/format'
import { useNotches } from '@/features/hazelnotch/queries'
import { SgtStatus } from '@/features/seeker/sgt-status'
import { formatError } from '@/utils/format-error'

const USD = 1_000_000n
const EXAMPLE = { contribution: 20n * USD, size: 5 }

// The notch passport: every program-signed record (a Solana Attestation Service attestation, one per
// sealed seat) for this wallet, the credit line they add up to, and what that line buys up front.
export default function NotchScreen() {
  const { account } = useSeekerWallet()
  const wallet = account?.address
  const passport = useNotches(wallet)
  const config = useQuery({ queryFn: loadConfig, queryKey: ['config'], staleTime: Infinity })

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
  const withNotches = data ? split(BigInt(data.creditAvailable)) : null
  const newcomer = split(0n)

  return (
    <Screen>
      <Card>
        <Heading>{short(wallet, 6)}</Heading>
        <SgtStatus owner={wallet} />
        {passport.isPending ? (
          <Body muted>Reading your notches from the Solana Attestation Service…</Body>
        ) : passport.isError ? (
          <Notice text={formatError(passport.error)} tone="danger" />
        ) : data ? (
          <>
            <Body>
              {data.summary.circles} circle{data.summary.circles === 1 ? '' : 's'} · {data.summary.turnsKept} of{' '}
              {data.summary.turnsDue} turns kept · {data.summary.defaults} default
              {data.summary.defaults === 1 ? '' : 's'}
            </Body>
            <Small>
              Paid {money(data.summary.paid)} · on time{' '}
              {data.summary.turnsDue ? Math.round(data.summary.onTimeRate * 100) : 0}%
              {data.source === 'chain' ? ' · read straight from chain' : ''}
            </Small>
          </>
        ) : null}
      </Card>

      {data ? (
        <Card>
          <Heading>Credit line {money(data.creditLine)}</Heading>
          <Small>
            {money(data.creditAvailable)} free right now. The program counts it as already paid, so it releases more of
            a pot to you up front.
          </Small>
          <Divider />
          <Body>
            Your next first-turn pot ({money(EXAMPLE.contribution)} × {EXAMPLE.size} = {money(pot)}):
          </Body>
          {withNotches ? (
            <Small>
              You get {money(withNotches.upfront)} up front, {money(withNotches.holdback)} held back
              {withNotches.fromCredit > 0n ? `, ${money(withNotches.fromCredit)} backed by your notches` : ''}
              {withNotches.fee > 0n ? `, fee ${money(withNotches.fee)}` : ''}.
            </Small>
          ) : null}
          <Small>
            A newcomer gets {money(newcomer.upfront)} up front and {money(newcomer.holdback)} held back
            {withNotches && withNotches.upfront > newcomer.upfront
              ? `: your notches are worth ${money(withNotches.upfront - newcomer.upfront)} more today.`
              : '.'}
          </Small>
        </Card>
      ) : null}

      <Card>
        <Heading>Notches</Heading>
        {data && data.notches.length === 0 ? (
          <Body muted>No notches yet. Finish a circle and each sealed seat writes one here.</Body>
        ) : null}
        {data?.notches.map((n, i) => (
          <Card key={n.address} style={i === 0 ? undefined : undefined}>
            <Row>
              <Body>
                {n.defaulted ? 'Defaulted' : 'Kept'} · circle {short(n.circle)}
              </Body>
              <Small>{n.sealedAt ? new Date(n.sealedAt * 1000).toLocaleDateString() : ''}</Small>
            </Row>
            <Small>
              {n.turnsKept}/{n.turnsDue} turns kept · paid {money(n.paid)} · took {(n.upfrontBps / 100).toFixed(0)}% up
              front · credit line {money(n.creditLine)}
            </Small>
            <LinkText url={explorer.address(n.address)}>Notch {short(n.address)} on explorer</LinkText>
          </Card>
        ))}
      </Card>
    </Screen>
  )
}
