import { constants } from 'node:zlib'

import { createMiddleware } from 'remix/router'
import { compression } from 'remix/middleware/compression'
import { render } from 'remix/middleware/render'
import { staticFiles } from 'remix/middleware/static'
import { formData } from 'remix/middleware/form-data'
import { methodOverride } from 'remix/middleware/method-override'
import { session } from 'remix/middleware/session'
import { asyncContext } from 'remix/middleware/async-context'

import { assetServer } from '../assets.ts'
import { loadDatabase } from '../data/db.ts'
import { logger } from '../log.ts'
import { accessLog } from './accessLog.ts'
import { canonicalHost } from './canonicalHost.ts'
import { loadAuth } from './auth.ts'
import { inPlace } from './inPlace.ts'
import { sessionCookie, sessionStorage, upgradeLegacySessionCookie } from './session.ts'

// Brotli's default is its maximum, 11, which is for files compressed once at
// build time: on a page compressed per request it cost the profile ~200ms of
// CPU over gzip, and browsers ask for brotli first. 5 is a few percent bigger.
const BROTLI_QUALITY = 5
const renderLog = logger('render')

// The router's middleware, in the order it runs. Kept out of router.ts so
// context.ts can derive AppContext from it: router.ts imports the controllers,
// and the controllers import context.ts, so typing the context off router.ts
// would be a cycle.
export const appMiddleware = createMiddleware(
  // First, so static files on an old address are redirected too.
  canonicalHost(),
  // Ahead of the rest, so it wraps everything after it: pages, and the static files —
  // UIkit's stylesheet is ~280KB raw and ~31KB compressed.
  //
  // A page is flushed a chunk at a time, as it is rendered. Left to itself the
  // compressor holds output until it has a block's worth, which kept a page's
  // first chunk back until its streamed frames had arrived too: the profile
  // sent its spinner only once there was nothing left to wait for. A page is a
  // handful of chunks, so flushing each costs next to nothing in size.
  compression({
    zlib: (response) => (isHtml(response) ? { flush: constants.Z_SYNC_FLUSH } : {}),
    brotli: (response) => ({
      params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY },
      ...(isHtml(response) ? { flush: constants.BROTLI_OPERATION_FLUSH } : {}),
    }),
  }),
  staticFiles('./public', { index: false }),
  accessLog(),
  inPlace(),
  // Frames, and the script URLs and import map entries of hydrated components.
  render({
    assets: assetServer,
    onError(error) {
      renderLog.error('render failed', error)
    },
  }),
  // Default max file size (2 MiB) is too small for some ratings.csv exports.
  formData({ maxFileSize: 25 * 1024 * 1024 }),
  methodOverride(),
  upgradeLegacySessionCookie(),
  session(sessionCookie, sessionStorage),
  loadDatabase(),
  loadAuth(),
  // So the nav can ask who is signed in (an admin gets the Admin link) without
  // every page threading it through as a prop.
  asyncContext(),
)

function isHtml(response: Response): boolean {
  return response.headers.get('Content-Type')?.startsWith('text/html') ?? false
}
