import type { Handle, RemixNode } from 'remix/component'
import { unsafeHTML } from 'remix/component'
import { ImportMap } from 'remix/component/server'

import { assetServer } from '../../assets.ts'
import { LinkPreviewTags, type LinkPreview } from './link-preview.tsx'

export interface DocumentProps {
  children?: RemixNode
  head?: RemixNode
  // The page's own title; the app name is appended here. Absent, the tab reads
  // just the app name.
  title?: string
  // What a link to this page shows when shared. Absent, it is the app's own.
  preview?: LinkPreview
}

const APP_NAME = readAppDisplayName('On%20Deck')

const ENTRY = 'app/browser/entry.ts'

const UIKIT_HREF = '/vendor/uikit/uikit.min.css'
const UIKIT_LAYER = `@layer uikit, defaults, rmx; @import url(${UIKIT_HREF}) layer(uikit);`

// The entry's URL, every module it imports (so the browser fetches the whole
// graph at once rather than discovering it an import at a time) and the import
// map its bare specifiers resolve through.
//
// Awaited here, at startup, because a component can't await. It has to be the
// asset server's answer, not a URL built from the route: once assets are
// fingerprinted (see assets.ts) the plain path is a 404, so a page rendered
// before the lookup landed would load with no scripts at all. The asset server
// doesn't watch files (watch: false), so the answer can't go stale.
const entry = await assetServer.getScriptEntry(ENTRY)

export function Document(handle: Handle<DocumentProps>) {
  return () => {
    let { children, head, title, preview } = handle.props

    return (
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <meta name="theme-color" content="#f9f8f4" />
          <meta name="apple-mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-status-bar-style" content="default" />
          <meta name="apple-mobile-web-app-title" content={APP_NAME} />
          <link rel="manifest" href="/manifest.webmanifest" />
          <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
          <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link
            rel="stylesheet"
            href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;1,9..40,400&family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;1,9..144,400;1,9..144,500&display=swap"
          />
          <title>{title ? `${title} | ${APP_NAME}` : APP_NAME}</title>
          <LinkPreviewTags appName={APP_NAME} preview={preview} />
          {/* UIkit goes in a cascade layer ranked below `rmx`, the layer every
              css() rule is written into, so a call site's layout beats UIkit's
              element defaults (its heading and paragraph margins, list padding)
              rather than losing to them at any specificity. `defaults`, app.css's
              own headings and links, sits between the two for the same reason.
              The rest of app.css stays unlayered, above them all. A layer
              ranks by where it is first named, which is why this comes before
              any stylesheet or streamed rule. */}
          {/* The preload starts the fetch at once: the preload scanner doesn't
              see an @import inside a <style>, so without it the request waits
              for the parser to reach this block. */}
          <link rel="preload" as="style" href={UIKIT_HREF} />
          <style innerHTML={unsafeHTML(UIKIT_LAYER)} />
          <link rel="stylesheet" href="/app.css" />
          {/* Before any module script or preload: it is what their bare
              imports resolve through. Merged with the maps of the page's
              hydrated components, so the document has one. */}
          <ImportMap value={entry.importMap} />
          {entry.preloads.map((href) => (
            <link key={href} rel="modulepreload" href={href} />
          ))}
          {head}
        </head>
        <body>
          {children}
          <script type="module" src={entry.href}></script>
        </body>
      </html>
    )
  }
}

function readAppDisplayName(value: string): string {
  return value.startsWith('%%') ? 'Remix App' : decodeURIComponent(value)
}
