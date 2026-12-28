import { appLink } from '../data/mail.ts'
import type { ChatReply } from './reply.ts'

// The button under a list of picks that gives their source links in one block.
// The links are read back out of the message it is on, so a press shows only
// what the chat could already see.

export const COPY_LINKS = 'copy_links'

// "Copy TMDB links", or null when no pick has a source to copy.
export function copyLinksLabel(reply: ChatReply): string | null {
  const names = new Set(reply.picks?.flatMap(({ source }) => (source ? [source.label] : [])))
  if (names.size === 0) return null
  return names.size === 1 ? `Copy ${[...names][0]} links` : 'Copy all links'
}

// The addresses in a Discord message's markdown. A bracket that is only text
// was escaped when the message was written.
export function linksInMarkdown(markdown: string): string[] {
  return [...markdown.matchAll(/(?<!\\)\]\((https?:[^\s)]+)\)/g)].map(([, href]) => href)
}

export function copyLinksReply(hrefs: string[]): ChatReply {
  const onDeck = new URL(appLink('/')).origin
  const sources = hrefs.filter((href) => URL.canParse(href) && new URL(href).origin !== onDeck)
  if (sources.length === 0) return { text: 'There are no links to copy here.' }
  return { text: 'Every link, ready to copy:', code: sources.join('\n') }
}
