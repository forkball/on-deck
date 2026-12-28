import { linkChatAccount } from '../data/chat/accounts.ts'
import type { Db } from '../data/db.ts'
import { appLink } from '../data/mail.ts'
import { displayLabel } from '../data/users.ts'
import { routes } from '../routes.ts'
import type { ChatReply } from './reply.ts'

export function connectionsPath(): string {
  return routes.profile.edit.index.href(null, { searchParams: { tab: 'connections' } })
}

export function notLinkedReply(): ChatReply {
  return {
    text: "This chat account isn't connected to On Deck yet. Connect it from Settings, under Connections.",
    link: { label: 'Open Settings', href: appLink(connectionsPath()) },
  }
}

export async function linkReply(
  db: Db,
  chat: Parameters<typeof linkChatAccount>[1],
  code: string,
): Promise<ChatReply> {
  const user = await linkChatAccount(db, chat, code)
  if (user) return { text: `Connected to ${displayLabel(user)} on On Deck. Try /recommend.` }
  return {
    text: "That code didn't work. Codes last ten minutes and work once, so get a new one from Settings.",
    link: { label: 'Open Settings', href: appLink(connectionsPath()) },
  }
}
