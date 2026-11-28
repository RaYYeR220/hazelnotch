import { useEffect, useState } from 'react'

/** Wall clock in unix seconds, for event handlers (render code should use useNow). */
export const nowSeconds = () => Date.now() / 1000

/**
 * Wall clock in unix seconds, refreshed every `ms`. Kept in state so countdowns re-render: the React
 * Compiler would otherwise memoize a bare Date.now() read in render.
 */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(nowSeconds)
  useEffect(() => {
    const timer = setInterval(() => setNow(nowSeconds()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return now
}
