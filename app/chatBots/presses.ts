import { inList } from 'remix/data-table'

import { findUserByChatAccount } from '../data/chat/accounts.ts'
import type { Db } from '../data/db.ts'
import { appLink } from '../data/mail.ts'
import {
  DISLIKED_INPUT_VALUE,
  getMediaItemDetail,
  getUserInteractionForItem,
  logInteraction,
  parseRatingSubmission,
  updateInteraction,
  type InteractionStatus,
} from '../data/mediaItems.ts'
import { parseMediaMetadata } from '../data/mediaMetadata.ts'
import { checkTitleUnlocksQuietly } from '../data/profileTitles/unlocks.ts'
import {
  INTERACTION_SOURCES,
  mediaItems,
  type ChatPlatform,
  type MediaItem,
  type User,
} from '../data/schema.ts'
import { parseInteractionStatus, statusLabel, statusOptionsFor } from '../interactionStatus.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, mediaTypeUiFor, parseMediaType } from '../mediaTypes.ts'
import { notLinkedReply } from './linking.ts'
import type { ChatButton, ChatPick, ChatReply } from './reply.ts'

// The buttons under the bots' messages, and what a press of each does.
//
// A button carries everything its press needs, so nothing is stored between
// presses and one still works after a restart. What the picks were is read back
// out of the message the button is on, so a press shows only what the chat
// could already see.
//
//   copy_links            every source link in one block
//   log                   asks which pick
//   log:<item>            asks how to log it
//   log:<item>:<status>   logs it, and asks for a rating once it is finished
//   rate:<item>:<rating>  rates it

const COPY_LINKS = 'copy_links'
const LOG = 'log'

export function pickButtons(picks: ChatPick[]): ChatButton[] {
  const catalogs = new Set(picks.flatMap(({ source }) => (source ? [source.label] : [])))
  const buttons: ChatButton[] = []
  if (picks.some(({ href }) => href)) buttons.push({ label: 'Log a pick', action: LOG })
  if (catalogs.size > 0) {
    const label = catalogs.size === 1 ? `Copy ${[...catalogs][0]} links` : 'Copy all links'
    buttons.push({ label, action: COPY_LINKS })
  }
  return buttons
}

export interface Press {
  platform: ChatPlatform
  // Whoever pressed it, who need not be whoever the picks are for.
  externalId: string
  action: string
  // Every link in the message the button is on.
  hrefs: string[]
}

export interface PressAnswer {
  reply: ChatReply
  // Whether it takes the place of the message the button is on.
  replaces: boolean
  // What is left to do once the answer is on its way.
  after?: () => Promise<void>
}

// Null for a button this doesn't know.
export async function answerPress(db: Db, press: Press): Promise<PressAnswer | null> {
  const { platform, externalId, action, hrefs } = press
  if (action === COPY_LINKS) return { reply: copyLinksReply(hrefs), replaces: false }

  const [kind, itemId, value = ''] = action.split(':')
  if (kind !== LOG && kind !== 'rate') return null

  const user = await findUserByChatAccount(db, platform, externalId)
  if (!user) return { reply: notLinkedReply(), replaces: false }
  if (itemId === undefined) return { reply: await whichPick(db, hrefs), replaces: false }

  const item = /^\d{1,9}$/.test(itemId) ? await getMediaItemDetail(db, Number(itemId)) : null
  if (!item) return { reply: { text: "That title isn't on On Deck any more." }, replaces: true }

  if (kind === 'rate') {
    if (!RATINGS.includes(value)) return null
    await saveToLog(db, user, item, { status: 'consumed', ...parseRatingSubmission(value) })
    return {
      reply: {
        text: `Rated ${titleOf(item)}: ${ratingLabel(value)}.`,
        link: openLink(item),
      },
      replaces: true,
    }
  }

  if (!value) return { reply: await howToLog(db, user, item), replaces: true }

  const status = parseInteractionStatus(value)
  if (!status) return null
  await saveToLog(db, user, item, { status })
  const finished = status === 'consumed'
  return {
    reply: {
      text: `Logged ${titleOf(item)} as "${statusLabel(status, item.type)}".${finished ? ' How was it?' : ''}`,
      buttons: finished ? ratingButtons(item) : undefined,
      link: openLink(item),
    },
    replaces: true,
    after: async () => {
      await checkTitleUnlocksQuietly(db, user.id)
    },
  }
}

const isOnDeck = (href: string): boolean => new URL(href).origin === new URL(appLink('/')).origin

function copyLinksReply(hrefs: string[]): ChatReply {
  const sources = hrefs.filter((href) => URL.canParse(href) && !isOnDeck(href))
  if (sources.length === 0) return { text: 'There are no links to copy here.' }
  return { text: 'Every link, ready to copy:', code: sources.join('\n') }
}

// The titles whose On Deck pages are linked to, in the order they are listed.
function linkedItemIds(hrefs: string[]): number[] {
  return hrefs.flatMap((href) => {
    if (!URL.canParse(href) || !isOnDeck(href)) return []
    const { pathname } = new URL(href)
    const id = Number(/\/(\d{1,9})$/.exec(pathname)?.[1])
    return ACTIVE_MEDIA_TYPES.some((type) => MEDIA_TYPE_UI[type].hrefs.show(id) === pathname) ? [id] : []
  })
}

async function whichPick(db: Db, hrefs: string[]): Promise<ChatReply> {
  const ids = linkedItemIds(hrefs)
  const items = ids.length > 0 ? await db.findMany(mediaItems, { where: inList('id', ids) }) : []
  if (items.length === 0) return { text: 'There are no picks to log here.' }
  return {
    text: 'Which one?',
    buttons: items
      .toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      .map((item) => ({ label: titleOf(item), action: `${LOG}:${item.id}` })),
  }
}

async function howToLog(db: Db, user: User, item: MediaItem): Promise<ChatReply> {
  const type = parseMediaType(item.type)
  if (!type) return { text: "That title can't be logged." }
  const logged = await getUserInteractionForItem(db, user.id, item.id)
  const already = logged ? ` It's in your log as "${statusLabel(logged.status, type)}".` : ''
  return {
    text: `Log ${titleOf(item)} as what?${already}`,
    buttons: statusOptionsFor(type).map(({ value, label }) => ({
      label,
      action: `${LOG}:${item.id}:${value}`,
    })),
  }
}

// A title already logged is edited, which keeps the day it was finished: a
// rating given a week later doesn't move it.
async function saveToLog(
  db: Db,
  user: User,
  item: MediaItem,
  entry: { status: InteractionStatus; rating?: number | null; disliked?: boolean | null },
): Promise<void> {
  const logged = await getUserInteractionForItem(db, user.id, item.id)
  if (logged) await updateInteraction(db, logged.id, user.id, entry)
  else await logInteraction(db, user.id, item.id, { ...entry, source: INTERACTION_SOURCES.manual })
}

const RATINGS = ['5', '4.5', '4', '3.5', '3', '2.5', '2', '1.5', '1', '0.5', DISLIKED_INPUT_VALUE]

const ratingLabel = (value: string): string => (value === DISLIKED_INPUT_VALUE ? 'Not for me' : `${value}★`)

const ratingButtons = (item: MediaItem): ChatButton[] =>
  RATINGS.map((value) => ({ label: ratingLabel(value), action: `rate:${item.id}:${value}` }))

function titleOf(item: MediaItem): string {
  const { releaseYear } = parseMediaMetadata(item.metadata)
  return releaseYear == null ? item.title : `${item.title} (${releaseYear})`
}

const openLink = (item: MediaItem) => ({
  label: 'Open in On Deck',
  href: appLink(mediaTypeUiFor(item.type).hrefs.show(item.id)),
})
