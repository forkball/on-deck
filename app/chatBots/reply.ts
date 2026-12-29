// What a bot says, before it is written in either platform's markup.

export interface ChatPick {
  title: string
  year: number | null
  reason: string
  // Null for a pick no catalog entry was found for, which has no page.
  href: string | null
  // Its page on the catalog it came from.
  source?: ChatLink
}

interface ChatLink {
  label: string
  href: string
}

export interface ChatButton {
  label: string
  // See presses.ts. Telegram holds 64 bytes, some of them kept for telegram.ts.
  action: string
}

export interface ChatReply {
  heading?: string
  text: string
  picks?: ChatPick[]
  // Shown as is, in a block either app copies whole.
  code?: string
  buttons?: ChatButton[]
  link?: ChatLink
}

interface Markup {
  // The most a message can hold.
  limit: number
  escape: (text: string) => string
  bold: (escaped: string) => string
  link: (escaped: string, href: string) => string
  code: (text: string) => string
}

export const DISCORD_MARKUP: Markup = {
  // An embed's description, which is where a list of picks goes.
  limit: 4096,
  escape: (text) => text.replace(/[\\*_~`|>#[\]()<-]/g, '\\$&'),
  bold: (escaped) => `**${escaped}**`,
  // A bracket in the address would end the link early.
  link: (escaped, href) => `[${escaped}](${href.replaceAll('(', '%28').replaceAll(')', '%29')})`,
  // Nothing inside a block is markup.
  code: (text) => `\`\`\`\n${text}\n\`\`\``,
}

// The addresses in what `link` wrote. A bracket that is only text was escaped.
export function linksInDiscordMarkup(markdown: string): string[] {
  return [...markdown.matchAll(/(?<!\\)\]\((https?:[^\s)]+)\)/g)].map(([, href]) => href)
}

const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (char) => HTML_ENTITIES[char])

export const TELEGRAM_MARKUP: Markup = {
  limit: 4096,
  escape: escapeHtml,
  bold: (escaped) => `<b>${escaped}</b>`,
  link: (escaped, href) => `<a href="${escapeHtml(href)}">${escaped}</a>`,
  code: (text) => `<pre>${escapeHtml(text)}</pre>`,
}

// Picks that would overflow the message are left off whole rather than cut
// mid-tag, which Telegram refuses outright; the link has the rest.
export function renderReply(reply: ChatReply, markup: Markup): string {
  const linkTo = ({ label, href }: ChatLink) => markup.link(markup.escape(label), href)
  const footer = reply.link ? `\n\n${linkTo(reply.link)}` : ''
  const heading = reply.heading && markup.bold(markup.escape(reply.heading))
  let body = [heading, markup.escape(reply.text)].filter(Boolean).join('\n')

  for (const [index, pick] of (reply.picks ?? []).entries()) {
    const name = markup.escape(pick.year == null ? pick.title : `${pick.title} (${pick.year})`)
    const title = markup.bold(pick.href ? markup.link(name, pick.href) : name)
    const source = pick.source ? ` · ${linkTo(pick.source)}` : ''
    const block = `\n\n${index + 1}. ${title}${source}${pick.reason && `\n${markup.escape(pick.reason)}`}`
    if (body.length + block.length + footer.length > markup.limit) break
    body += block
  }
  if (reply.code) body += `\n${markup.code(reply.code)}`
  return body + footer
}
