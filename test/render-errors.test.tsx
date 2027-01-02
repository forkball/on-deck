import assert from 'node:assert/strict'
import * as http from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, afterEach, before, beforeEach, describe, it } from 'node:test'

import { Frame } from 'remix/component'
import { createRouter } from 'remix/router'

import { appMiddleware } from '../app/middleware/stack.ts'
import { requestListener } from '../app/requestListener.ts'

function BrokenPage() {
  return () => {
    throw new Error('page render exploded')
  }
}

function BrokenFrame() {
  return () => {
    throw new Error('frame render exploded')
  }
}

function PageWithBrokenFrame() {
  return () => (
    <html>
      <body>
        <h1>Shell ready</h1>
        <Frame src="/broken-frame" fallback={<p>Loading frame…</p>} />
      </body>
    </html>
  )
}

describe('render and requestListener onError', () => {
  const errors: string[] = []
  const real = { info: console.info, error: console.error }

  let server: http.Server
  let baseUrl: string
  let onSlowRequestStarted: (() => void) | undefined
  let onAbortSeen: (() => void) | undefined

  before(async () => {
    const router = createRouter({ middleware: appMiddleware })

    router.get('/broken-page', (context) => context.render(<BrokenPage />))
    router.get('/broken-frame', (context) => context.render(<BrokenFrame />))
    router.get('/page-with-broken-frame', (context) => context.render(<PageWithBrokenFrame />))
    router.get('/ok', () => new Response('ok'))
    router.get('/stream-boom', () => {
      let sent = false
      const body = new ReadableStream({
        pull(controller) {
          if (!sent) {
            sent = true
            controller.enqueue(new TextEncoder().encode('partial body'))
          } else {
            controller.error(new Error('mid-stream failure'))
          }
        },
      })
      return new Response(body, { headers: { 'Content-Type': 'text/plain' } })
    })
    router.get('/slow-abort', ({ request }) => {
      onSlowRequestStarted?.()
      return new Promise<Response>((_, reject) => {
        const timer = setTimeout(() => reject(new Error('timed out')), 5000)
        request.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            onAbortSeen?.()
            reject(request.signal.reason)
          },
          { once: true },
        )
      })
    })

    server = http.createServer(requestListener((request) => router.fetch(request)))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    baseUrl = `http://127.0.0.1:${port}`
  })

  after(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  beforeEach(() => {
    errors.length = 0
    console.info = () => {}
    console.error = (...args: unknown[]) => void errors.push(args.map(String).join(' '))
  })

  afterEach(() => {
    onSlowRequestStarted = undefined
    onAbortSeen = undefined
    Object.assign(console, real)
  })

  it('logs a deliberate throw inside a page component and answers 500', async () => {
    const response = await fetch(`${baseUrl}/broken-page`)

    assert.equal(response.status, 500)
    assert.equal(await response.text(), 'Internal Server Error')
    assert.ok(
      errors.some((line) => line.includes('[render] render failed') && line.includes('page render exploded')),
    )
    assert.ok(
      errors.some((line) => line.includes('[http] request failed') && line.includes('page render exploded')),
    )
  })

  it('logs a mid-stream frame render failure after headers are sent', async () => {
    const response = await fetch(`${baseUrl}/page-with-broken-frame`)
    const html = await response.text()

    assert.equal(response.status, 200)
    assert.match(html, /Shell ready/)
    assert.match(html, /Loading frame…/)
    assert.ok(
      errors.some(
        (line) => line.includes('[render] render failed') && line.includes('frame render exploded'),
      ),
    )
  })

  it('logs a mid-stream response body failure and keeps serving', async () => {
    await assert.rejects(async () => {
      const response = await fetch(`${baseUrl}/stream-boom`)
      await response.text()
    })

    // Allow the listener's async error hook to run after the socket closes.
    await new Promise((resolve) => setImmediate(resolve))

    assert.ok(
      errors.some((line) => line.includes('[http] request failed') && line.includes('mid-stream failure')),
    )

    const after = await fetch(`${baseUrl}/ok`)
    assert.equal(after.status, 200)
    assert.equal(await after.text(), 'ok')
  })

  it('does not log client disconnects as server errors', async () => {
    const started = new Promise<void>((resolve) => {
      onSlowRequestStarted = resolve
    })
    const aborted = new Promise<void>((resolve) => {
      onAbortSeen = resolve
    })
    const controller = new AbortController()
    const pending = fetch(`${baseUrl}/slow-abort`, { signal: controller.signal }).catch(() => {})

    await started
    controller.abort()
    await Promise.all([pending, aborted])
    await new Promise((resolve) => setImmediate(resolve))

    assert.deepEqual(
      errors.filter((line) => line.includes('[http] request failed')),
      [],
    )
  })

  it('logs malformed requests while keeping the 400 response', async () => {
    const { port } = new URL(baseUrl)
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port: Number(port), path: '/\\bad', method: 'GET' },
        (res) => {
          res.resume()
          res.on('end', () => resolve(res.statusCode))
        },
      )
      req.on('error', reject)
      req.end()
    })

    assert.equal(status, 400)
    assert.ok(
      errors.some((line) => line.includes('[http] request failed') && line.includes('backslash in path')),
    )
  })
})
