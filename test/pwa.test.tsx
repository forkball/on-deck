import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, it } from 'node:test'
import { renderToString } from 'remix/component/server'
import { staticFiles } from 'remix/middleware/static'

import { Document } from '../app/ui/components/document.tsx'

interface ManifestIcon {
  src: string
  sizes: string
  type: string
  purpose?: string
}

interface ManifestShortcut {
  name: string
  url: string
  icons?: ManifestIcon[]
}

interface WebManifest {
  name: string
  short_name: string
  start_url: string
  scope: string
  display: string
  background_color: string
  theme_color: string
  icons: ManifestIcon[]
  shortcuts?: ManifestShortcut[]
}

const PUBLIC_DIR = path.resolve('public')

async function serveStatic(pathname: string): Promise<Response> {
  const middleware = staticFiles(PUBLIC_DIR, { index: false })
  const url = new URL(pathname, 'http://localhost:44100')
  const context = {
    method: 'GET',
    url,
    request: new Request(url, { method: 'GET' }),
  }
  return middleware(context as never, async () => new Response('Not Found', { status: 404 }))
}

describe('PWA assets and document metadata', () => {
  it('links the manifest, icons, theme colour, and standalone viewport in Document', async () => {
    const html = await renderToString(
      <Document title="Home">
        <p>hello</p>
      </Document>,
    )

    assert.match(html, /<meta[^>]*name="viewport"[^>]*viewport-fit=cover/)
    assert.match(html, /<meta[^>]*name="theme-color"[^>]*content="#f9f8f4"/)
    assert.match(html, /<meta[^>]*name="apple-mobile-web-app-capable"[^>]*content="yes"/)
    assert.match(html, /<link[^>]*rel="manifest"[^>]*href="\/manifest\.webmanifest"/)
    assert.match(html, /<link[^>]*rel="apple-touch-icon"[^>]*href="\/icons\/apple-touch-icon\.png"/)
  })

  it('ships a valid installable manifest whose referenced icons all exist', async () => {
    const raw = await readFile(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8')
    const manifest = JSON.parse(raw) as WebManifest

    assert.equal(manifest.name, 'On Deck')
    assert.equal(manifest.start_url, '/')
    assert.equal(manifest.scope, '/')
    assert.equal(manifest.display, 'standalone')

    assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192' && icon.purpose === 'any'))
    assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'any'))
    assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable'))

    const allIcons = [
      ...manifest.icons,
      ...(manifest.shortcuts ?? []).flatMap((shortcut) => shortcut.icons ?? []),
    ]
    for (const icon of allIcons) {
      assert.ok(icon.src.startsWith('/'), `icon src should be root-relative: ${icon.src}`)
      await access(path.join(PUBLIC_DIR, icon.src.slice(1)))
    }
  })

  it('serves the manifest, service worker, offline fallback, and icons with the right MIME types', async () => {
    const cases: [string, RegExp][] = [
      ['/manifest.webmanifest', /^application\/manifest\+json/],
      ['/sw.js', /^text\/javascript/],
      ['/offline.html', /^text\/html/],
      ['/icons/icon-192.png', /^image\/png/],
      ['/icons/icon-512.png', /^image\/png/],
      ['/icons/icon-maskable-512.png', /^image\/png/],
      ['/icons/apple-touch-icon.png', /^image\/png/],
    ]

    for (const [pathname, contentType] of cases) {
      const response = await serveStatic(pathname)
      assert.equal(response.status, 200, `${pathname} should return 200`)
      assert.match(response.headers.get('Content-Type') ?? '', contentType, `${pathname} MIME type`)
    }
  })
})
