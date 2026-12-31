import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import { getContext } from 'remix/middleware/async-context'

import { NotificationBell } from '../../browser/notification-bell.tsx'
import { signedInUser } from '../../middleware/auth.ts'
import { ProfileMenu } from '../../browser/profile-menu.tsx'
import { routes } from '../../routes.ts'
import { PHONE } from '../shared/breakpoints.ts'
import { ButtonLink, Link } from '../shared/form-controls.tsx'

// The width of an app page: Page's default column takes it too.
export const NAV_WIDTH = 'var(--width-app)'

export type MobileNavTab = 'home' | 'search' | 'picks' | 'notifications' | 'profile'

export function activeMobileTab(pathname: string): MobileNavTab | null {
  if (pathname === '/') return 'home'
  if (pathname === '/media' || pathname.endsWith('/search')) return 'search'
  if (pathname === '/recommendations' || pathname.startsWith('/recommendations/')) return 'picks'
  if (pathname === '/notifications' || pathname.startsWith('/notifications/')) return 'notifications'
  if (
    pathname === '/profile' ||
    pathname.startsWith('/profile/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  ) {
    return 'profile'
  }
  return null
}

function currentContext() {
  try {
    return getContext()
  } catch {
    return null
  }
}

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

function NavIconSvg(handle: Handle<{ children?: RemixNode; size?: number }>) {
  return () => (
    <svg
      viewBox="0 0 24 24"
      width={handle.props.size ?? 20}
      height={handle.props.size ?? 20}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="1.65"
      stroke-linecap="round"
      stroke-linejoin="round"
      mix={css({ display: 'block' })}
    >
      {handle.props.children}
    </svg>
  )
}

function HomeIcon() {
  return () => (
    <NavIconSvg>
      <path d="M3.5 10.5 12 3.5l8.5 7" />
      <path d="M5.5 9.5V20h5v-5.5h3V20h5V9.5" />
    </NavIconSvg>
  )
}

function SearchIcon() {
  return () => (
    <NavIconSvg>
      <path d="M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0M15.5 15.5 21 21" />
    </NavIconSvg>
  )
}

// Larger than the other icons because its tab has no label under it.
function PicksIcon() {
  return () => (
    <NavIconSvg size={28}>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z" />
    </NavIconSvg>
  )
}

function ProfileIcon() {
  return () => (
    <NavIconSvg>
      <circle cx="12" cy="8.5" r="3.75" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </NavIconSvg>
  )
}

function MobileBottomNav(handle: Handle<{ active: MobileNavTab | null }>) {
  return () => {
    const { active } = handle.props
    return (
      <nav class="mobile-bottom-nav" aria-label="Primary navigation">
        <Link
          href={routes.home.href()}
          variant="mobile-nav"
          aria-current={active === 'home' ? 'page' : undefined}
        >
          <HomeIcon />
          <span>Home</span>
        </Link>
        <Link
          href={routes.media.href()}
          variant="mobile-nav"
          aria-current={active === 'search' ? 'page' : undefined}
        >
          <SearchIcon />
          <span>Search</span>
        </Link>
        <Link
          href={routes.recommendations.index.href()}
          variant="mobile-nav"
          aria-label="Recommendations"
          aria-current={active === 'picks' ? 'page' : undefined}
        >
          <PicksIcon />
        </Link>
        <NotificationBell
          href={routes.notifications.index.href()}
          countHref={routes.notifications.unreadCount.href()}
          label="Notifications"
          active={active === 'notifications'}
        />
        <Link
          href={routes.profile.index.href()}
          variant="mobile-nav"
          aria-current={active === 'profile' ? 'page' : undefined}
        >
          <ProfileIcon />
          <span>Profile</span>
        </Link>
      </nav>
    )
  }
}

export function Nav(
  handle: Handle<{ authed: boolean; displayName?: string; width?: string; overlay?: boolean }>,
) {
  return () => {
    const { authed, displayName, width = NAV_WIDTH, overlay = false } = handle.props
    const context = currentContext()
    const isAdmin = context ? (signedInUser(context)?.is_admin ?? false) : false
    const activeTab = activeMobileTab(context?.url.pathname ?? '')

    return (
      <>
        <header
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
              ...(overlay
                ? { '@media (max-width: 640px)': { padding: '18px 20px' } }
                : {
                    [PHONE]: {
                      padding: 'calc(12px + env(safe-area-inset-top)) 20px 12px',
                    },
                  }),
            })}
          >
            <Link href={routes.home.href()} variant="brand" tapArea>
              <BrandMark />
              On Deck
            </Link>
            {authed ? (
              <nav
                aria-label="Primary"
                mix={css({
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  marginLeft: 'auto',
                  // Moves into MobileBottomNav on phones so the top bar stays
                  // calm and thumb-reachable destinations sit at the bottom.
                  [PHONE]: { display: 'none' },
                })}
              >
                {/* One entry for both: Users is a tab on the search pages. */}
                <Link
                  href={routes.media.href()}
                  aria-label="Search"
                  variant="wrap"
                  tapArea
                  mix={css({ display: 'inline-flex', alignItems: 'center', color: 'var(--text)' })}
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
                  adminHref={isAdmin ? routes.admin.index.href() : undefined}
                  logoutHref={routes.auth.logout.href()}
                />
              </nav>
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
        </header>
        {authed && <MobileBottomNav active={activeTab} />}
      </>
    )
  }
}
