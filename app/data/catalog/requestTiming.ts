import { formatDuration, logger } from '../../log.ts'

const log = logger('catalog')

// One line per provider request, for the providers that don't go through
// fetchWithRetry (which logs only the attempts that fail). `what` is the endpoint
// or path, never the URL: TMDB's carries the API key as a query parameter.
//
// `note` is for time spent before the request that the provider's own latency
// would otherwise be blamed for, such as waiting for a rate-limit slot.
export async function timedRequest(
  provider: string,
  what: string,
  request: () => Promise<Response>,
  note?: string,
): Promise<Response> {
  const startedAt = Date.now()
  const suffix = note ? ` (${note})` : ''

  try {
    const response = await request()
    log.info(`${provider} ${what} ${response.status} ${formatDuration(Date.now() - startedAt)}${suffix}`)
    return response
  } catch (error) {
    // Rethrown untouched: this only says which request it was and how long it took.
    log.warn(`${provider} ${what} failed after ${formatDuration(Date.now() - startedAt)}${suffix}`, error)
    throw error
  }
}
