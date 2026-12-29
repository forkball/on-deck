import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { getContext } from 'remix/middleware/async-context'

import { NotificationBell } from '../../browser/notification-bell.tsx'
import { signedInUser } from '../../middleware/auth.ts'
import { ProfileMenu } from '../../browser/profile-menu.tsx'
import { routes } from '../../routes.ts'
import { ButtonLink, Link } from '../shared/form-controls.tsx'

// The width of an app page: Page's default column takes it too.
export const NAV_WIDTH = 'var(--width-app)'

export function BrandMark() {
  return () => (
    <span class="brand-mark" aria-hidden="true">
      <span mix={css({ background: 'var(--movie)' })} />
      <span mix={css({ background: 'var(--tv)' })} />
      <span mix={css({ background: 'var(--book)' })} />
      <span mix={css({ background: 'var(--game)' })} />
    </span>
  )
}

function SearchIcon() {
  return () => (
    <svg viewBox="0 0 24 24" width={20} height={20} mix={css({ display: 'block', color: 'var(--text)' })}>
      <path
        d="M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0M15.5 15.5 21 21"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
      />
    </svg>
  )
}

export function Nav(
  handle: Handle<{ authed: boolean; displayName?: string; width?: string; overlay?: boolean }>,
) {
  return () => {
    const { authed, displayName, width = NAV_WIDTH, overlay = false } = handle.props

    return (
      <nav
        mix={css(
          overlay
            ? {
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                zIndex: 20,
                fontSize: '14px',
              }
            : {
                borderBottom: '1px solid var(--rule)',
                background: 'var(--canvas)',
                fontSize: '14px',
              },
        )}
      >
        <div
          mix={css({
            display: 'flex',
            alignItems: 'center',
            gap: '20px',
            maxWidth: width,
            margin: '0 auto',
            padding: overlay ? '22px 36px' : '14px 24px',
            ...(overlay ? { '@media (max-width: 640px)': { padding: '18px 20px' } } : {}),
          })}
        >
          <Link href={routes.home.href()} variant="brand" tapArea>
            <BrandMark />
            On Deck
          </Link>
          {authed ? (
            <div
              mix={css({
                display: 'flex',
                alignItems: 'center',
                gap: '16px',
                marginLeft: 'auto',
              })}
            >
              {/* One entry for both: Users is a tab on the search pages. */}
              <Link
                href={routes.media.href()}
                aria-label="Search"
                variant="wrap"
                tapArea
                mix={css({ display: 'inline-flex', alignItems: 'center' })}
              >
                <SearchIcon />
              </Link>
              <NotificationBell
                href={routes.notifications.index.href()}
                countHref={routes.notifications.unreadCount.href()}
              />
              <ProfileMenu
                displayName={displayName || 'My Profile'}
                links={[
                  {
                    href: routes.recommendations.index.href(),
                    label: 'Recommendations',
                  },
                  { href: routes.profile.index.href(), label: 'Profile' },
                ]}
                adminHref={signedInUser(getContext())?.is_admin ? routes.admin.index.href() : undefined}
                logoutHref={routes.auth.logout.href()}
              />
            </div>
          ) : (
            <div
              mix={css({
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                marginLeft: 'auto',
              })}
            >
              <Link
                href={routes.auth.login.index.href()}
                tapArea
                mix={css({
                  color: 'var(--ink)',
                  fontWeight: 500,
                  textDecoration: 'none',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-pill)',
                  whiteSpace: 'nowrap',
                  '&:hover': { color: 'var(--accent)' },
                })}
              >
                Log in
              </Link>
              <ButtonLink href={routes.auth.signup.index.href()} variant="primary" class="compact">
                Sign up
              </ButtonLink>
            </div>
          )}
        </div>
      </nav>
    )
  }
}
