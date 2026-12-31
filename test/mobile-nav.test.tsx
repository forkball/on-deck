import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { renderToString } from 'remix/component/server'

import { FloatingAction, FloatingActions } from '../app/ui/components/floating-actions.tsx'
import { activeMobileTab, Nav } from '../app/ui/components/nav.tsx'

describe('activeMobileTab', () => {
  it('maps each top-level section and its nested routes to its bottom tab', () => {
    assert.equal(activeMobileTab('/'), 'home')
    assert.equal(activeMobileTab('/media'), 'search')
    assert.equal(activeMobileTab('/movies/search'), 'search')
    assert.equal(activeMobileTab('/users/search'), 'search')
    assert.equal(activeMobileTab('/recommendations'), 'picks')
    assert.equal(activeMobileTab('/recommendations/shortlist'), 'picks')
    assert.equal(activeMobileTab('/notifications'), 'notifications')
    assert.equal(activeMobileTab('/profile'), 'profile')
    assert.equal(activeMobileTab('/profile/edit'), 'profile')
    assert.equal(activeMobileTab('/admin'), 'profile')
  })

  it('leaves detail pages neutral rather than lighting up an unrelated tab', () => {
    assert.equal(activeMobileTab('/movies/488'), null)
    assert.equal(activeMobileTab('/books/12'), null)
    assert.equal(activeMobileTab('/users/42'), null)
  })
})

describe('Nav mobile bottom bar', () => {
  it('renders the five-tab mobile bottom nav when signed in', async () => {
    const html = await renderToString(<Nav authed displayName="alex" />)

    assert.match(html, /class="mobile-bottom-nav"/)
    for (const label of ['Home', 'Search', 'Notifications', 'Profile']) {
      assert.ok(html.includes(`<span>${label}</span>`), `missing mobile tab: ${label}`)
    }
    assert.match(html, /<a[^>]*aria-label="Recommendations"/)
  })

  it('omits the mobile bottom nav when signed out', async () => {
    const html = await renderToString(<Nav authed={false} />)

    assert.doesNotMatch(html, /mobile-bottom-nav/)
    assert.ok(html.includes('Log in'))
    assert.ok(html.includes('Sign up'))
  })
})

describe('FloatingActions', () => {
  it('renders primary and secondary floating action labels wired to modal checkboxes', async () => {
    const html = await renderToString(
      <FloatingActions>
        <FloatingAction for="verdict" icon={<span>*</span>} label="Would I like it?" />
        <FloatingAction for="log" icon={<span>+</span>} label="Log" emphasis="primary" />
      </FloatingActions>,
    )

    assert.match(html, /<label[^>]*for="verdict"[^>]*class="toggle-label fab-item"/)
    assert.match(html, /<label[^>]*for="log"[^>]*class="toggle-label fab-item primary"/)
  })
})
