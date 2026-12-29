import { appLink } from '../data/mail.ts'
import type { ChatButton, ChatPick } from './reply.ts'

// The buttons under a list of picks. A button names what it does and nothing
// is stored between presses, so one still works after a restart; what the picks
// were is read back out of the message it is on. What each opens is in
// discord-forms.ts, and in telegram-log-form.ts and copy-links.ts for Telegram.

export const COPY_LINKS = 'copy_links'
export const LOG_PICKS = 'log'

export function pickButtons(picks: ChatPick[]): ChatButton[] {
  const catalogs = new Set(picks.flatMap(({ source }) => (source ? [source.label] : [])))
  const buttons: ChatButton[] = []
  if (picks.some(({ href }) => href)) buttons.push({ label: 'Log picks', action: LOG_PICKS })
  if (catalogs.size > 0) {
    const label = catalogs.size === 1 ? `Copy ${[...catalogs][0]} links` : 'Copy links'
    buttons.push({ label, action: COPY_LINKS })
  }
  return buttons
}

export function isOnDeck(href: string): boolean {
  return URL.canParse(href) && new URL(href).origin === new URL(appLink('/')).origin
}
