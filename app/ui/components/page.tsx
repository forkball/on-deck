import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { BackLink } from '../back-link.ts'
import { Document } from './document.tsx'
import { Nav, NAV_WIDTH } from './nav.tsx'
import { Link } from '../shared/form-controls.tsx'

// The three column widths a page comes in. `wide` is the nav's own width, for
// pages whose content is itself wide — tabs, result grids, a poster beside its
// details. `narrow` is a lone form.
const MAIN_STYLES = {
  narrow: css({ maxWidth: '420px', margin: '0 auto', padding: '32px 24px' }),
  default: css({ maxWidth: '640px', margin: '0 auto', padding: '32px 24px' }),
  wide: css({ maxWidth: NAV_WIDTH, margin: '0 auto', padding: '32px 24px' }),
}

const backStyle = css({ margin: '0 0 16px' })

// The heading's own bottom margin (UIkit's) moved onto the row, so the action
// centres on the heading's text rather than on its margin box.
const headingRowStyle = css({
  display: 'flex',
  alignItems: 'center',
  gap: '16px',
  margin: '0 0 20px',
})
const headingInRowStyle = css({ flex: '1 1 auto', margin: 0, minWidth: 0, overflowWrap: 'break-word' })
const actionInRowStyle = css({ flex: 'none' })

export type PageWidth = keyof typeof MAIN_STYLES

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
  // The signed-in member's name for the nav. Absent on signed-out pages.
  displayName?: string
  // Anything that belongs in <head> beyond the title (a page's own script).
  head?: RemixNode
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
      displayName,
      head,
    } = handle.props

    return (
      <Document title={title ?? undefined} head={head}>
        <Nav authed={displayName !== undefined} displayName={displayName} />
        <main mix={MAIN_STYLES[width]}>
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
