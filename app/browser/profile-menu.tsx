import { clientEntry, css, ref } from 'remix/component'
import { popover } from '../ui/shared/card.ts'
import { Button, Link } from '../ui/shared/form-controls.tsx'

export type ProfileMenuLink = {
  href: string
  label: string
}

export type ProfileMenuProps = {
  displayName: string
  links: ProfileMenuLink[]
  adminHref?: string
  logoutHref: string
}

// <details>/<summary> drives the toggle with no JS, but closing on an outside
// click needs real click handling. A :focus-within version raced with the
// menu's own links — Safari doesn't focus a plain <a> on click, so blur-close
// hid the menu before the click landed.
//
// URLs arrive as plain string props: the browser bundle is limited to
// app/browser/**, and routes.ts lives outside it.
export const ProfileMenu = clientEntry<ProfileMenuProps>(import.meta.url, function ProfileMenu(handle) {
  return () => {
    const { displayName, links, adminHref, logoutHref } = handle.props

    return (
      <details
        mix={[
          css({
            position: 'relative',
            '& summary': {
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 12px',
              borderRadius: 'var(--radius-pill)',
              border: '1px solid var(--rule)',
              backgroundColor: 'var(--paper)',
              color: 'var(--ink)',
              fontWeight: 500,
              cursor: 'pointer',
              listStyle: 'none',
            },
            '& summary:hover': {
              borderColor: 'var(--accent)',
              color: 'var(--accent)',
            },
            '& summary::-webkit-details-marker': {
              display: 'none',
            },
            '& .chevron': {
              display: 'inline-block',
              fontSize: '10px',
              transition: 'transform 0.15s ease',
              '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
            },
            '&[open] .chevron': {
              transform: 'rotate(180deg)',
            },
            '& .menu': {
              display: 'flex',
              position: 'absolute',
              top: '100%',
              right: 0,
              zIndex: 10,
              flexDirection: 'column',
              gap: '4px',
              marginTop: '4px',
              minWidth: '180px',
              padding: '8px',
              ...popover(),
              // On a touch screen the rows are 44px (app.css), and touch: a gap
              // between them would be a strip a tap lands on nothing in.
              '@media (pointer: coarse)': { gap: 0 },
            },
            // Admin (maintenance, not a member's own place) and Log out (an
            // action, not a place) each get a line setting them apart from the
            // member's destinations: the menu's 4px gap above, 4px below, the
            // same --rule the tab underlines use.
            '& .menu .menu-section': {
              display: 'flex',
              flexDirection: 'column',
              margin: 0,
              marginTop: '4px',
              paddingTop: '4px',
              borderTop: '1px solid var(--rule)',
            },
            // Log out is drawn as one of the links (menu-link, in app.css), though
            // it has to be a form button. Width is the one thing css() can set.
            '& .menu button': {
              width: '100%',
            },
          }),
          ref((node, signal) => {
            const details = node
            const summary = details.querySelector('summary')

            const sync = () => summary?.setAttribute('aria-expanded', String(details.open))
            sync()
            details.addEventListener('toggle', sync, { signal })

            document.addEventListener(
              'click',
              (event) => {
                if (!details.open) return
                if (summary?.contains(event.target as Node)) return
                details.open = false
              },
              { signal },
            )

            details.addEventListener(
              'keydown',
              (event) => {
                if (event.key !== 'Escape' || !details.open) return
                details.open = false
                summary?.focus()
              },
              { signal },
            )

            // Tabbing past the last item leaves the menu open over the page.
            details.addEventListener(
              'focusout',
              (event) => {
                const next = event.relatedTarget as Node | null
                if (next && !details.contains(next)) details.open = false
              },
              { signal },
            )
          }),
        ]}
      >
        <summary aria-expanded="false" class="tap-area">
          <span class="trigger-label">{displayName || 'My Profile'}</span>
          <span class="chevron" aria-hidden="true">
            ▾
          </span>
        </summary>
        <div class="menu">
          {links.map((link) => (
            <Link key={link.href} href={link.href} variant="menu">
              {link.label}
            </Link>
          ))}
          {adminHref ? (
            <div class="menu-section">
              <Link href={adminHref} variant="menu">
                Admin
              </Link>
            </div>
          ) : null}
          <form method="post" action={logoutHref} class="menu-section">
            <Button type="submit" variant="menu-link">
              Log out
            </Button>
          </form>
        </div>
      </details>
    )
  }
})
