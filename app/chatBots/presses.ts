import { appLink } from '../data/mail.ts'
import type { ChatButton, ChatPick, ChatReply } from './reply.ts'

// The buttons under a list of picks. A button names what it does and nothing
// is stored between presses, so one still works after a restart; what the picks
// were is read back out of the message it is on. Logging differs by platform:
// discord-log-forms.ts and telegram-log-form.ts.

export const COPY_LINKS = 'copy_links'
export const LOG_PICKS = 'log'

export function pickButtons(picks: ChatPick[]): ChatButton[] {
  const catalogs = new Set(picks.flatMap(({ source }) => (source ? [source.label] : [])))
  const buttons: ChatButton[] = []
  if (picks.some(({ href }) => href)) buttons.push({ label: 'Log picks', action: LOG_PICKS })
  if (catalogs.size > 0) {
    const label = catalogs.size === 1 ? `Copy ${[...catalogs][0]} links` : 'Copy all links'
    buttons.push({ label, action: COPY_LINKS })
  }
  return buttons
}

export function isOnDeck(href: string): boolean {
  return URL.canParse(href) && new URL(href).origin === new URL(appLink('/')).origin
}

export function copyLinksReply(hrefs: string[]): ChatReply {
  const sources = hrefs.filter((href) => URL.canParse(href) && !isOnDeck(href))
  if (sources.length === 0) return { text: 'There are no links to copy here.' }
  return { text: 'Every link, ready to copy:', code: sources.join('\n') }
}
