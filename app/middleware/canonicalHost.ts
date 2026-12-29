import type { Middleware } from 'remix/router'

// Sends the `*.fly.dev` name and `www.` to the one domain. One host matters:
// the session cookie is host-only, and Steam's return_to is built from the
// request's host. Off until CANONICAL_HOST is set (see the README).
//
// Only named aliases are redirected, so a stray CANONICAL_HOST in a local .env
// can't bounce localhost to production.
export function canonicalHost(canonical = process.env.CANONICAL_HOST): Middleware {
  return (context, next) => {
    if (!canonical) return next()

    const url = new URL(context.request.url)
    const isAlias = url.hostname === `www.${canonical}` || url.hostname.endsWith('.fly.dev')
    if (!isAlias) return next()
    // Telegram counts a redirect as a failed delivery, and the bot goes silent.
    if (url.pathname.startsWith('/bots/')) return next()

    // 308 keeps the method and body, so a form posted mid-switch still lands.
    url.protocol = 'https:'
    url.host = canonical
    return new Response(null, { status: 308, headers: { Location: url.href } })
  }
}
