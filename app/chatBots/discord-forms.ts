import type { Db } from '../data/db.ts'
import type { MediaItem, User } from '../data/schema.ts'
import { parseInteractionStatus, statusOptionsFor } from '../interactionStatus.ts'
import { parseMediaType } from '../mediaTypes.ts'
import { copyableItems, NO_LINKS, sourceLinks } from './copy-links.ts'
import {
  linkedItemIds,
  loadItems,
  logEntries,
  NO_PICKS,
  parseItemId,
  RATING_CHOICES,
  saveToLog,
  titleOf,
} from './log-picks.ts'
import type { ChatReply } from './reply.ts'

// Discord's pop-up forms for logging picks and copying their links, seen only by whoever opened one:
// https://docs.discord.com/developers/components/reference
//
// To log, a form holds five fields, too few for one per pick, so it has one per status
// and each takes any number of titles. Ratings are a second form, opened from
// the reply to the first: a form can't open another by itself.

const LOG_FORM = 'log_form'
const RATE = 'rate'
const RATE_FORM = 'rate_form'
const COPY_FORM = 'copy_form'

const MAX_FIELDS = 5
const FIELD_LABEL_LIMIT = 45
const OPTION_LABEL_LIMIT = 100

const LABEL = 18
const STRING_SELECT = 3

interface Choice {
  label: string
  value: string
}

export interface DiscordForm {
  custom_id: string
  title: string
  components: object[]
}

function field(name: string, label: string, choices: Choice[], max: number) {
  return {
    type: LABEL,
    label: label.slice(0, FIELD_LABEL_LIMIT),
    component: {
      type: STRING_SELECT,
      custom_id: name,
      options: choices.map((choice) => ({ ...choice, label: choice.label.slice(0, OPTION_LABEL_LIMIT) })),
      required: false,
      min_values: 0,
      max_values: max,
    },
  }
}

// Null when the message has no picks that can be logged.
export async function logForm(db: Db, hrefs: string[]): Promise<DiscordForm | null> {
  const items = await loadItems(db, linkedItemIds(hrefs))
  // A run's picks are all of one type.
  const type = parseMediaType(items[0]?.type)
  if (!type) return null
  const titles = items.map((item) => ({ label: titleOf(item), value: String(item.id) }))
  return {
    custom_id: LOG_FORM,
    title: 'Log picks',
    components: statusOptionsFor(type).map(({ value, label }) => field(value, label, titles, titles.length)),
  }
}

// "rate:12,15" opens a form for those titles. Null for any other button.
export async function rateForm(db: Db, action: string): Promise<DiscordForm | null> {
  const [kind, ids] = action.split(':')
  if (kind !== RATE) return null
  const items = await loadItems(db, parseIds(ids))
  if (items.length === 0) return null
  return {
    custom_id: `${RATE_FORM}:${ids}`,
    title: 'Rate them',
    components: items
      .slice(0, MAX_FIELDS)
      .map((item) => field(String(item.id), titleOf(item), RATING_CHOICES, 1)),
  }
}

// Null when no pick has a link to copy.
export async function copyForm(db: Db, hrefs: string[]): Promise<DiscordForm | null> {
  const items = await copyableItems(db, hrefs)
  if (items.length === 0) return null
  const titles = items.map((item) => ({ label: titleOf(item), value: String(item.id) }))
  return {
    // Every title, for when none is chosen.
    custom_id: `${COPY_FORM}:${titles.map(({ value }) => value).join(',')}`,
    title: 'Copy links',
    components: [
      {
        ...field(COPY_FORM, 'Which ones?', titles, titles.length),
        description: 'Leave this empty for all of them.',
      },
    ],
  }
}

// Null for any other form.
export async function copyFormReply(
  db: Db,
  formId: string,
  chosen: Map<string, string[]>,
): Promise<ChatReply | null> {
  const [form, all] = formId.split(':')
  if (form !== COPY_FORM) return null
  const code = sourceLinks(await loadItems(db, parseIds(chosen.get(COPY_FORM)?.join(',') || all)))
  return code ? { text: 'Ready to copy:', code } : { text: NO_LINKS }
}

function parseIds(ids: string | undefined): number[] {
  return (ids ?? '').split(',').flatMap((id) => parseItemId(id) ?? [])
}

export interface FormAnswer {
  reply: ChatReply
  // Whether it takes the place of the reply the form was opened from.
  replaces: boolean
}

// What was chosen in each field, by the field's name. Null for a form this
// doesn't know.
export async function saveForm(
  db: Db,
  user: User,
  formId: string,
  chosen: Map<string, string[]>,
): Promise<FormAnswer | null> {
  const [form, ids] = formId.split(':')
  if (form === LOG_FORM) return { reply: await saveStatuses(db, user, chosen), replaces: false }
  if (form === RATE_FORM) return { reply: await saveRatings(db, user, parseIds(ids), chosen), replaces: true }
  return null
}

async function saveStatuses(db: Db, user: User, chosen: Map<string, string[]>): Promise<ChatReply> {
  const picked = [...chosen].flatMap(([name, values]) => {
    const status = parseInteractionStatus(name)
    return status ? values.flatMap((value) => ({ id: parseItemId(value) ?? 0, status })) : []
  })
  const items = await loadItems(
    db,
    picked.map(({ id }) => id),
  )
  if (items.length === 0) return { text: 'Nothing was chosen, so nothing was logged.' }

  const statusesOf = (item: MediaItem) => picked.filter(({ id }) => id === item.id)
  const clear = items.filter((item) => statusesOf(item).length === 1)
  const unclear = items.filter((item) => statusesOf(item).length > 1)
  await Promise.all(clear.map((item) => saveToLog(db, user, item.id, statusesOf(item)[0].status)))

  const finished = clear.filter((item) => statusesOf(item)[0].status === 'consumed')
  return {
    heading: clear.length > 0 ? 'Logged' : undefined,
    text:
      unclear.length > 0
        ? `Not logged, because you chose more than one status: ${unclear.map(titleOf).join(', ')}.`
        : '',
    picks: await logEntries(db, user, clear),
    buttons: rateButton(finished.map(({ id }) => id)),
  }
}

async function saveRatings(
  db: Db,
  user: User,
  ids: number[],
  chosen: Map<string, string[]>,
): Promise<ChatReply> {
  const items = await loadItems(db, ids)
  await Promise.all(
    items.map(async ({ id }) => {
      const rating = chosen.get(String(id))?.[0]
      if (RATING_CHOICES.some(({ value }) => value === rating)) {
        await saveToLog(db, user, id, 'consumed', rating)
      }
    }),
  )
  if (items.length === 0) return { text: NO_PICKS }
  return {
    heading: 'Logged',
    text: '',
    picks: await logEntries(db, user, items),
    // Whatever one form had no room for.
    buttons: rateButton(items.slice(MAX_FIELDS).map(({ id }) => id)),
  }
}

const rateButton = (ids: number[]) =>
  ids.length > 0 ? [{ label: 'Rate them', action: `${RATE}:${ids.join(',')}` }] : undefined
