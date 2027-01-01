import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { BackLink } from '../back-link.ts'
import { routes } from '../../routes.ts'
import { Document } from './document.tsx'
import type { LinkPreview } from './link-preview.tsx'
import { BrandMark, Nav, NAV_WIDTH } from './nav.tsx'
import { PHONE } from '../shared/breakpoints.ts'
import { Link } from '../shared/form-controls.tsx'

// The nav sets the width of an app page, so content lines up with the bar
// above it. `narrow` is for a lone form; `wide` lets the landing page breathe.
const MAIN_STYLES = {
  default: css({
    maxWidth: NAV_WIDTH,
    margin: '0 auto',
    padding: '32px 24px 56px',
    [PHONE]: { padding: '24px 20px 56px' },
  }),
  narrow: css({
    maxWidth: 'var(--width-narrow)',
    margin: '0 auto',
    padding: '32px 24px 56px',
    [PHONE]: { padding: '24px 20px 56px' },
  }),
  wide: css({ width: '100%' }),
}

// Signed-in phones carry a fixed bottom navigation bar; holding its height in
// the flow keeps the end of every page scrollable out from under it.
const MOBILE_NAV_CLEARANCE = css({
  [PHONE]: { paddingBottom: 'calc(84px + env(safe-area-inset-bottom))' },
})

const backStyle = css({ margin: '0 0 16px' })

// The heading's own bottom margin (UIkit's) moved onto the row, so the action
// centres on the heading's text rather than on its margin box.
const headingRowStyle = css({
  display: 'flex',
  alignItems: 'center',
  gap: '16px',
  margin: '0 0 20px',
})
const headingInRowStyle = css({
  flex: '1 1 auto',
  margin: 0,
  minWidth: 0,
  overflowWrap: 'break-word',
  [PHONE]: { fontSize: '1.45rem' },
})
const actionInRowStyle = css({ flex: 'none' })

export type PageWidth = keyof typeof MAIN_STYLES
export type PageChrome = 'default' | 'landing' | 'auth'

export interface PageProps {
  children?: RemixNode
  // The page's <h1>. Left out by a page that places its heading inside its own
  // layout (a poster beside the title); `main h1` in app.css still puts
  // it at the same height as everyone else's.
  heading?: string
  // A control at the far end of the heading's line: the page's one action
  // (Settings on your profile). A long heading wraps beside it rather than
  // pushing it onto a line of its own.
  headingAction?: RemixNode
  // The browser tab's title, before the app name is appended. Defaults to the
  // heading; null leaves the tab reading just the app name.
  title?: string | null
  // Where "back" goes, above the heading, when the page was opened from
  // somewhere worth returning to.
  back?: BackLink | null
  width?: PageWidth
  // Page frame treatment: `default` for app screens, `landing` for the
  // overlaid transparent nav over the wide launch hero, `auth` for the
  // centered card over soft sage/linen blobs.
  chrome?: PageChrome
  // The signed-in member's name for the nav. Absent on signed-out pages.
  displayName?: string
  // Anything that belongs in <head> beyond the title (a page's own script).
  head?: RemixNode
  // What a link to this page shows when shared, when that isn't the app's own.
  preview?: LinkPreview
}

// Every page's frame: nav, the centred column, the back link and the heading,
// in that order, so no page arranges them its own way and puts its title at a
// different height from the next one.
export function Page(handle: Handle<PageProps>) {
  return () => {
    const {
      children,
      heading,
      title = heading,
      headingAction,
      back,
      width = 'default',
      chrome = 'default',
      displayName,
      head,
      preview,
    } = handle.props

    if (chrome === 'auth') {
      return (
        <Document title={title ?? undefined} head={head} preview={preview}>
          <div class="auth-wrap">
            <div class="auth-bg" aria-hidden="true">
              <span class="auth-blob auth-blob-1" />
              <span class="auth-blob auth-blob-2" />
              <span class="auth-blob auth-blob-3" />
              <span class="auth-blob auth-blob-4" />
            </div>
            <main class="auth-card">
              <div mix={css({ marginBottom: '22px' })}>
                <Link href={routes.home.href()} variant="brand" tapArea>
                  <BrandMark />
                  On Deck
                </Link>
              </div>
              {heading !== undefined && (
                <h1 mix={css({ fontSize: '30px', marginBottom: '12px' })}>{heading}</h1>
              )}
              {children}
            </main>
          </div>
        </Document>
      )
    }

    const isLanding = chrome === 'landing'
    const authed = displayName !== undefined

    return (
      <Document title={title ?? undefined} head={head} preview={preview}>
        <Nav
          authed={authed}
          displayName={displayName}
          width={isLanding ? 'var(--width-wide)' : NAV_WIDTH}
          overlay={isLanding}
        />
        <main
          mix={
            authed
              ? [MAIN_STYLES[isLanding ? 'wide' : width], MOBILE_NAV_CLEARANCE]
              : MAIN_STYLES[isLanding ? 'wide' : width]
          }
        >
          {back && (
            <p mix={backStyle}>
              <Link href={back.href} tapArea>
                {back.label}
              </Link>
            </p>
          )}
          {heading !== undefined &&
            (headingAction ? (
              <div mix={headingRowStyle}>
                <h1 mix={headingInRowStyle}>{heading}</h1>
                <div mix={actionInRowStyle}>{headingAction}</div>
              </div>
            ) : (
              <h1>{heading}</h1>
            ))}
          {children}
        </main>
      </Document>
    )
  }
}
