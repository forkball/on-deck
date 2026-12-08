import type { Handle, RemixNode } from 'remix/ui'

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

const UIKIT_HREF = '/vendor/uikit/uikit.min.css'
const UIKIT_LAYER = `@layer uikit, rmx; @import url(${UIKIT_HREF}) layer(uikit);`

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
          {/* UIkit goes in a cascade layer ranked below `rmx`, the layer every
              css() rule is written into, so a call site's layout beats UIkit's
              element defaults (its heading and paragraph margins, list padding)
              rather than losing to them at any specificity. app.css stays
              unlayered, above both. A layer ranks by where it is first named,
              which is why this comes before any stylesheet or streamed rule. */}
          {/* The preload starts the fetch at once: the preload scanner doesn't
              see an @import inside a <style>, so without it the request waits
              for the parser to reach this block. */}
          <link rel="preload" as="style" href={UIKIT_HREF} />
          <style innerHTML={UIKIT_LAYER} />
          <link rel="stylesheet" href="/app.css" />
          {entryPreloads.map((href) => (
            <link key={href} rel="modulepreload" href={href} />
          ))}
          {head}
        </head>
        <body>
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
