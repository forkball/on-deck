// What a bot says, before it is written in either platform's markup.

export interface ChatPick {
  title: string
  year: number | null
  reason: string
  // Null for a pick no catalog entry was found for, which has no page.
  href: string | null
}

export interface ChatReply {
  heading?: string
  text: string
  picks?: ChatPick[]
  link?: { label: string; href: string }
}

interface Markup {
  // The most a message can hold.
  limit: number
  escape: (text: string) => string
  bold: (escaped: string) => string
  link: (escaped: string, href: string) => string
}

export const DISCORD_MARKUP: Markup = {
  // An embed's description, which is where a list of picks goes.
  limit: 4096,
  escape: (text) => text.replace(/[\\*_~`|>#[\]()<-]/g, '\\$&'),
  bold: (escaped) => `**${escaped}**`,
  link: (escaped, href) => `[${escaped}](${href})`,
}

const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (char) => HTML_ENTITIES[char])

export const TELEGRAM_MARKUP: Markup = {
  limit: 4096,
  escape: escapeHtml,
  bold: (escaped) => `<b>${escaped}</b>`,
  link: (escaped, href) => `<a href="${escapeHtml(href)}">${escaped}</a>`,
}

// Picks that would overflow the message are left off whole rather than cut
// mid-tag, which Telegram refuses outright; the link has the rest.
export function renderReply(reply: ChatReply, markup: Markup): string {
  const footer = reply.link ? `\n\n${markup.link(markup.escape(reply.link.label), reply.link.href)}` : ''
  const heading = reply.heading && markup.bold(markup.escape(reply.heading))
  let body = [heading, markup.escape(reply.text)].filter(Boolean).join('\n')

  for (const [index, pick] of (reply.picks ?? []).entries()) {
    const name = markup.escape(pick.year == null ? pick.title : `${pick.title} (${pick.year})`)
    const title = markup.bold(pick.href ? markup.link(name, pick.href) : name)
    const block = `\n\n${index + 1}. ${title}\n${markup.escape(pick.reason)}`
    if (body.length + block.length + footer.length > markup.limit) break
    body += block
  }
  return body + footer
}
