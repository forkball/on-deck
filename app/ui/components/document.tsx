import type { Handle, RemixNode } from 'remix/ui'
import { css } from 'remix/ui'

import { assetServer } from '../../assets.ts'

export interface DocumentProps {
  children?: RemixNode
  head?: RemixNode
  // The page's own title; the app name is appended here. Absent, the tab reads
  // just the app name.
  title?: string
}

const APP_NAME = readAppDisplayName('On%20Deck')

const ENTRY = 'app/browser/entry.ts'

// The entry's URL, and every module it imports, so the browser can fetch the
// whole graph at once rather than discovering it an import at a time.
//
// Awaited here, at startup, because a component can't await. It has to be the
// asset server's answer, not a URL built from the route: once assets are
// fingerprinted (see assets.ts) the plain path is a 404, so a page rendered
// before the lookup landed would load with no scripts at all. Costs ~50ms once.
const [entryHref, entryGraph] = await Promise.all([
  assetServer.getHref(ENTRY),
  assetServer.getPreloads(ENTRY),
])
const entryPreloads = entryGraph.filter((url) => url !== entryHref)

export function Document(handle: Handle<DocumentProps>) {
  return () => {
    let { children, head, title } = handle.props

    return (
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
          <title>{title ? `${title} | ${APP_NAME}` : APP_NAME}</title>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Short+Stack&display=swap" />
          <link rel="stylesheet" href="/vendor/doodle/doodle.css" />
          <link rel="stylesheet" href="/app.css" />
          {entryPreloads.map((href) => (
            <link key={href} rel="modulepreload" href={href} />
          ))}
          {head}
        </head>
        <body class="doodle" mix={css({ margin: 0, fontFamily: "'Short Stack', cursive" })}>
          {children}
          <script type="module" src={entryHref}></script>
        </body>
      </html>
    )
  }
}

function readAppDisplayName(value: string): string {
  return value.startsWith('%%') ? 'Remix App' : decodeURIComponent(value)
}
