const TICK_MS = 1000

// Calls `tick` each second with how long a wait has gone on, until `signal`
// aborts. Measured rather than counted, since a page left in the background
// ticks late.
export function startClock(fromMs: number, signal: AbortSignal, tick: (elapsedMs: number) => void): void {
  const offset = fromMs - performance.now()
  const timer = setInterval(() => tick(performance.now() + offset), TICK_MS)
  signal.addEventListener('abort', () => clearInterval(timer))
}
