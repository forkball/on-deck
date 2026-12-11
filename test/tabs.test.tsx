import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { renderToString } from 'remix/component/server'

import { Tabs, type TabDefinition } from '../app/ui/components/tabs.tsx'

const tab = (id: string, extra: Partial<TabDefinition> = {}): TabDefinition => ({
  id,
  label: id[0]!.toUpperCase() + id.slice(1),
  panel: <p>{id} panel</p>,
  ...extra,
})

// The opening tag of the element carrying `id="…"` / `for="…"`.
const tagWith = (html: string, attr: string) =>
  html.match(new RegExp(`<[a-z]+ [^>]*${attr}[^>]*>`))?.[0] ?? ''

describe('Tabs', () => {
  it('makes the tabs on the page one radio group, each naming the panel it opens', async () => {
    const html = await renderToString(<Tabs idPrefix="t" active="two" tabs={[tab('one'), tab('two')]} />)

    assert.equal((html.match(/role="radiogroup"/g) ?? []).length, 1)
    for (const id of ['one', 'two']) {
      const radio = tagWith(html, `id="t-tab-${id}"`)
      assert.match(radio, /type="radio"/)
      assert.match(radio, new RegExp(`aria-controls="t-panel-${id}"`))
      assert.doesNotMatch(radio, /disabled|aria-hidden/)

      const panel = tagWith(html, `id="t-panel-${id}"`)
      assert.match(panel, /role="region"/)
      assert.match(panel, new RegExp(`aria-labelledby="t-tab-${id}"`))
    }
    assert.match(tagWith(html, 'id="t-tab-two"'), /checked/)
    assert.doesNotMatch(tagWith(html, 'id="t-tab-one"'), /checked/)
    assert.doesNotMatch(html, /aria-current/)
    // The radio before its label, both inside the group.
    assert.match(html, /role="radiogroup"[^>]*>(<input [^>]*><label [^>]*>[A-Z][a-z]+<\/label>){2}/)
  })

  it('leaves a tab that loads a page out of the group, as a link', async () => {
    const html = await renderToString(
      <Tabs idPrefix="t" tabs={[tab('one'), tab('two'), tab('far', { href: '/far', end: true })]} />,
    )

    const group = html.match(/role="radiogroup"[^>]*>(.*?)<\/div>/)?.[1] ?? ''
    assert.match(group, /id="t-tab-one"/)
    assert.match(group, /id="t-tab-two"/)
    assert.doesNotMatch(group, /href=/)
    assert.match(html, /<a [^>]*href="\/far"[^>]*>Far<\/a>/)
    assert.doesNotMatch(html, /t-panel-far|far panel/)
  })

  it('is navigation when only the open tab is on the page', async () => {
    const html = await renderToString(
      <Tabs
        idPrefix="t"
        active="two"
        tabs={[tab('one', { href: '/one' }), tab('two', { href: '/two' }), tab('three', { href: '/three' })]}
      />,
    )

    assert.doesNotMatch(html, /role="radiogroup"|role="region"|aria-controls/)
    // The radio only drives the CSS: not focusable, not announced.
    const radio = tagWith(html, 'id="t-tab-two"')
    assert.match(radio, /disabled/)
    assert.match(radio, /aria-hidden="true"/)
    assert.match(tagWith(html, 'for="t-tab-two"'), /aria-current="page"/)
    assert.match(html, /<a [^>]*href="\/one"/)
    assert.match(html, /<a [^>]*href="\/three"/)
  })
})
