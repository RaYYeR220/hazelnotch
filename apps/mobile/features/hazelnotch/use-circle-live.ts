import { Address } from '@solana/kit'
import { useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { formatError } from '@/utils/format-error'
import { api, ApiError, CircleSnapshot } from './api'
import { chainSnapshot } from './chain'
import { demoPlan } from './store'

export interface LiveCircle {
  snapshot: CircleSnapshot | null
  /** Where the last snapshot came from: the server's tick (which also advances the demo) or a chain read. */
  source: 'server' | 'chain' | null
  /** Server clock minus local clock, in seconds, so countdowns match the chain's deadlines. */
  skew: number
  /** Recent crank actions, newest first ("pay:Ab12:<sig>", "close:1:<sig>", ...). */
  activity: string[]
  error: string | null
  /** Tick again now instead of waiting for the next poll (after the member pays, for example). */
  refresh: () => void
}

const POLL_MS = 3000
const IDLE_POLL_MS = 15000

/**
 * While the screen is focused and the app is in the foreground, POST /api/demo/tick every 3 s. The tick
 * is what moves a demo circle along: bots pay, rounds close, seats seal. If the server is unreachable,
 * fall back to reading the circle from the chain so the screen still shows the truth.
 */
export function useCircleLive(circle: Address | null): LiveCircle {
  const [snapshot, setSnapshot] = useState<CircleSnapshot | null>(null)
  const [source, setSource] = useState<LiveCircle['source']>(null)
  const [skew, setSkew] = useState(0)
  const [activity, setActivity] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const wake = useRef<(() => void) | null>(null)

  useFocusEffect(
    useCallback(() => {
      if (!circle) return
      let stopped = false
      const sleep = (ms: number) =>
        new Promise<void>((resolve) => {
          const timer = setTimeout(done, ms)
          function done() {
            clearTimeout(timer)
            wake.current = null
            resolve()
          }
          wake.current = done
        })

      void (async () => {
        const plan = await demoPlan(circle)
        let finished = false
        let hasSnapshot = false
        while (!stopped) {
          if (AppState.currentState !== 'active') {
            await sleep(1000)
            continue
          }
          try {
            const result = await api.tick(circle, plan?.walker)
            if (stopped) break
            if (result.snapshot) {
              hasSnapshot = true
              setSnapshot(result.snapshot)
              setSkew(result.snapshot.now - Date.now() / 1000)
              finished = result.snapshot.status === 'Closed'
            }
            const done = result.actions.filter((a) => !a.includes(': skipped'))
            if (done.length) setActivity((prev) => [...done.reverse(), ...prev].slice(0, 20))
            setSource('server')
            setError(null)
          } catch (e) {
            if (stopped) break
            // The server answers 503 when the devnet RPC stalls for a moment: keep what we have, retry.
            if (e instanceof ApiError && e.status === 503 && hasSnapshot) {
              await sleep(POLL_MS)
              continue
            }
            const fallback = await chainSnapshot(circle).catch(() => null)
            if (fallback) {
              hasSnapshot = true
              setSnapshot(fallback)
              setSkew(0)
              setSource('chain')
              finished = fallback.status === 'Closed'
            }
            setError(formatError(e))
          }
          await sleep(finished ? IDLE_POLL_MS : POLL_MS)
        }
      })()

      return () => {
        stopped = true
        wake.current?.()
      }
    }, [circle]),
  )

  const refresh = useCallback(() => wake.current?.(), [])
  return { activity, error, refresh, skew, snapshot, source }
}
