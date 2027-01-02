import type * as http from 'node:http'
import { createRequestListener } from 'remix/node-fetch-server'

import { logger } from './log.ts'

const log = logger('http')

// Returns nothing from onError so node-fetch-server keeps its own 400/500
// responses and abort filtering. Kept out of server.ts so tests can run it
// without starting the HTTP server or background workers.
export function requestListener(
  handler: (request: Request) => Response | Promise<Response>,
): http.RequestListener {
  return createRequestListener(handler, {
    onError(error) {
      log.error('request failed', error)
    },
  })
}
