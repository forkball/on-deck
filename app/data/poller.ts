import type { Logger } from '../log.ts'

const IDLE_POLL_MS = 2000

// While the database can't be reached every poll fails the same way, and at
// 2s a time the stack traces bury everything else in `fly logs`. Failures
// double the wait up to a minute, and a success drops straight back to idle.
const MAX_BACKOFF_MS = 60_000

export function pollDelay(failures: number): number {
  if (failures <= 0) return IDLE_POLL_MS
  return Math.min(IDLE_POLL_MS * 2 ** failures, MAX_BACKOFF_MS)
}

// Runs a worker's `tick` over and over, one at a time, until stopped.
export function startPoller(log: Logger, tick: () => Promise<void>): { stop: () => void } {
  let stopped = false
  let failures = 0
  let timer: NodeJS.Timeout | null = null

  // The full error once, when an outage starts; after that a line per retry, so
  // the log still shows it is ongoing without repeating the same trace.
  async function poll(): Promise<void> {
    try {
      await tick()
      if (failures > 0) log.info(`worker recovered after ${failures} failed ticks`)
      failures = 0
    } catch (error) {
      failures++
      const retry = `retrying in ${pollDelay(failures) / 1000}s`
      if (failures === 1) log.error(`worker tick failed, ${retry}`, error)
      else log.warn(`worker tick failed ${failures} times in a row, ${retry}: ${errorSummary(error)}`)
    }
  }

  function schedule(): void {
    timer = setTimeout(() => {
      void poll().then(() => {
        if (!stopped) schedule()
      })
    }, pollDelay(failures))
  }

  schedule()

  return {
    stop() {
      stopped = true
      if (timer) clearTimeout(timer)
      timer = null
    },
  }
}

// pg's connect failures are AggregateErrors with an empty message, one inner
// error per address tried; the code is what says what went wrong.
function errorSummary(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const code = (error as { code?: unknown }).code
  return [code, error.message].filter(Boolean).join(' ') || error.name
}
