import { createHash } from 'node:crypto'

import { requestStructured, wasTooMuchToAnswer } from './claude.ts'
import { GenerationError } from './errors.ts'
import { fingerprintLog, hasMovedOn, type LogFingerprints } from './logChanges.ts'
import { ratingsOverTime, trajectoryField, type EarlierRating } from '../consumptions.ts'
import type { Db } from '../db.ts'
import { listUserMediaLog, type MediaType, type UserLogEntry } from '../mediaItems.ts'
import { userTasteProfiles, type UserTasteProfile } from '../schema.ts'
import { mediaTypeUiFor } from '../../mediaTypes.ts'
import { logger } from '../../log.ts'

const log = logger('taste-profile')

export interface TasteProfileData {
  liked_tags: string[]
  disliked_tags: string[]
}

export interface TasteProfileSettings {
  logLimit: number | null
  useNotes: boolean
}

export const PROFILE_LOG_LIMITS: readonly (number | null)[] = [10, 50, 100, null]

export function profileSettingsFor(user: {
  profile_log_limit: number | null
  profile_use_notes: boolean
}): TasteProfileSettings {
  return { logLimit: user.profile_log_limit, useNotes: user.profile_use_notes }
}

// Anything off the list couldn't have come from the form — read as the default
// rather than trusted.
export function parseProfileLogLimit(raw: string): number | null {
  const parsed = Number(raw)
  return PROFILE_LOG_LIMITS.includes(parsed) ? parsed : null
}

export async function getTasteProfile(db: Db, userId: number, mediaType: MediaType) {
  return db.findOne(userTasteProfiles, { where: { user_id: userId, media_type: mediaType } })
}

export interface UpsertTasteProfileInput extends TasteProfileData {
  summary: string
  // Fingerprint of the log this was written from, inside the existing JSON blob.
  logSignature?: string
  // The settings it was written under — see settingsKey.
  settings?: string
  entries?: LogFingerprints
}

// One statement, since two features asked for the same profile at once both write it.
export async function upsertTasteProfile(
  db: Db,
  userId: number,
  mediaType: MediaType,
  data: UpsertTasteProfileInput,
): Promise<void> {
  const written = {
    profile: JSON.stringify({
      liked_tags: data.liked_tags,
      disliked_tags: data.disliked_tags,
      logSignature: data.logSignature ?? '',
      settings: data.settings,
      entries: data.entries,
    }),
    summary: data.summary,
    updated_at: Date.now(),
  }
  await db
    .query(userTasteProfiles)
    .upsert(
      { user_id: userId, media_type: mediaType, ...written },
      { conflictTarget: ['user_id', 'media_type'], update: written },
    )
}

const PROFILE_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  properties: {
    summary: { type: 'string' as const },
    liked_tags: { type: 'array' as const, items: { type: 'string' as const } },
    disliked_tags: { type: 'array' as const, items: { type: 'string' as const } },
  },
  required: ['summary', 'liked_tags', 'disliked_tags'],
}

export interface RegeneratedTasteProfile extends UpsertTasteProfileInput {
  log: LogEntry[]
}

// Not the whole log once someone has narrowed it. Callers still need the log
// entire — exclusions have to know everything you've seen. Takes the head
// because the log arrives most recent first (updated_at desc).
export function profilePromptRows(log: LogEntry[], settings: TasteProfileSettings) {
  const scoped = settings.logLimit == null ? log : log.slice(0, settings.logLimit)

  return scoped.map((entry) => {
    const trajectory = ratingsOverTime(entry)
    return {
      title: entry.item?.title ?? 'Unknown title',
      status: entry.interaction.status,
      rating: entry.interaction.rating,
      disliked: entry.interaction.disliked,
      // Left out entirely rather than sent as null — a column of nulls is a claim
      // about the person rather than about what they chose to share.
      ...(settings.useNotes ? { notes: entry.interaction.notes } : {}),
      // Left out for a title finished once, for the same reason, and because the
      // verdict prompt prints these rows whole.
      ...(trajectory ? { ratings_over_time: trajectory } : {}),
    }
  })
}

// What ratings_over_time means, for any prompt that prints these rows, with
// `before` put ahead of it; said only when one of them carries it, as the
// field list names notes only when they are sent.
export function explainTrajectories(
  rows: readonly ReturnType<typeof profilePromptRows>[number][],
  before = ' ',
): string {
  if (!rows.some((row) => row.ratings_over_time)) return ''
  return (
    `${before}A title they finished more than once has ratings_over_time: what they gave it each time, ` +
    `oldest first, ending with the current rating ("unrated" where they gave none). A run that ` +
    `falls means it has worn on them, and one that rises means it grew on them: weigh the ` +
    `direction, not only the latest number.`
  )
}

// Most of a long log is unrated and has no note, so the empty fields would be
// much of what the model reads.
function promptLine(row: ReturnType<typeof profilePromptRows>[number]): string {
  return JSON.stringify(row, (_, value: unknown) =>
    value == null || value === false || value === '' ? undefined : value,
  )
}

// The settings are applied in code and never described to the model: what
// someone excluded is absent from the request, not something the model is asked
// to ignore. Exported so a test can confirm the withheld text appears nowhere.
export function buildProfilePrompt(
  loggedItems: ReturnType<typeof profilePromptRows>,
  mediaType: MediaType,
  settings: TasteProfileSettings,
): string {
  const noun = mediaTypeUiFor(mediaType).singular
  // Has to match what was actually sent, or it promises notes that aren't there.
  const fields = settings.useNotes
    ? `status, rating out of 5, whether they disliked it, and any notes they left`
    : `status, rating out of 5, and whether they disliked it`
  // Under a limit this says there is more further back, or the model takes ten
  // entries for the whole of someone's taste. Saying a thing exists is not
  // sending it — no excluded title, rating or note appears here.
  const ordering =
    settings.logLimit == null
      ? `They're listed most recently updated first.`
      : `These are their ${loggedItems.length} most recently updated, listed newest first — ` +
        `they may well have logged more further back. Weigh the recent ones as the better guide ` +
        `to where their taste is now.`

  return (
    `Here is a person's ${noun} log (${fields}), one entry per line. A field is left out where there is ` +
    `nothing to put in it.${explainTrajectories(loggedItems)} ${ordering}\n` +
    `${loggedItems.map(promptLine).join('\n')}\n\n` +
    `Write a short (2-4 sentence) natural-language summary of their taste, grounded only ` +
    `in what's above — no invented facts. Also derive liked_tags and disliked_tags: short, ` +
    `lowercase genre/mood/style tags (e.g. "slow-burn", "dystopian", "feel-good") inferred ` +
    `from what they rated highly vs. poorly. A "not_interested" status is one they turned ` +
    `down without trying — a dislike signal in its own right, carrying no rating. ` +
    `No rating on any other status means they simply never rated it: infer nothing ` +
    `about whether they liked it, and never treat it as a low score. Ratings run 0.5 to 5, ` +
    `so the bottom of the scale is 0.5, not 0. "disliked": true is the third answer to that ` +
    `same question: they finished it, didn't like it, and declined to put a number on ` +
    `it. Treat it as a firm dislike — it never carries a rating, and its absence of one ` +
    `is a refusal to score rather than a low score.`
  )
}

function requestProfile(prompt: string): Promise<UpsertTasteProfileInput> {
  return requestStructured<UpsertTasteProfileInput>('profile.model', {
    model: 'claude-sonnet-5-5',
    // Shared with the reasoning, which is what fills a budget here: the output
    // is small and fixed, but the thinking grows with the log it reads.
    max_tokens: 8000,
    output_config: {
      effort: 'medium',
      format: { type: 'json_schema', schema: PROFILE_SCHEMA },
    },
    messages: [{ role: 'user', content: prompt }],
  })
}

// Few enough that the thinking fits its budget, and still most of what recent
// taste looks like.
const RETRY_ENTRIES = 300

type RequestProfile = typeof requestProfile

// A log too big to get a whole answer about is asked about once more, newest
// entries only. The second prompt is told it is seeing part of the log.
export async function writeProfile(
  entries: LogEntry[],
  mediaType: MediaType,
  settings: TasteProfileSettings,
  request: RequestProfile = requestProfile,
): Promise<UpsertTasteProfileInput> {
  const rows = profilePromptRows(entries, settings)
  try {
    return await request(buildProfilePrompt(rows, mediaType, settings))
  } catch (error) {
    if (!wasTooMuchToAnswer(error)) throw error
    log.warn(`${mediaType} profile from ${rows.length} entries came back incomplete, asking again`, error)
    const smaller = rows.length > RETRY_ENTRIES ? { ...settings, logLimit: RETRY_ENTRIES } : settings
    return request(buildProfilePrompt(profilePromptRows(entries, smaller), mediaType, smaller))
  }
}

// Returns the whole log, not the slice, so callers excluding already-seen titles
// don't re-fetch.
//
// `entries` is optional only so the rebuild button can call this without one.
// ensureTasteProfile has already read them and passes them through — reading them
// again here is a second full log load per member per media type.
export async function regenerateTasteProfile(
  db: Db,
  userId: number,
  mediaType: MediaType,
  settings: TasteProfileSettings,
  entries?: LogEntry[],
  request?: RequestProfile,
): Promise<RegeneratedTasteProfile> {
  entries ??= await listUserMediaLog(db, userId, { type: mediaType })

  const written =
    profilePromptRows(entries, settings).length === 0
      ? { summary: '', liked_tags: [], disliked_tags: [] }
      : await writeProfile(entries, mediaType, settings, request)
  const profile = {
    ...written,
    logSignature: logSignature(entries, settings),
    settings: settingsKey(settings),
    entries: fingerprintLog(entries, settings),
  }

  await upsertTasteProfile(db, userId, mediaType, profile)
  return { ...profile, log: entries }
}

interface StoredProfile extends TasteProfileData {
  logSignature?: string
  // Absent on a profile written before these were kept.
  settings?: string
  entries?: LogFingerprints
}

export function parseStoredProfile(profile: UserTasteProfile): StoredProfile {
  try {
    const parsed = JSON.parse(profile.profile) as Partial<StoredProfile>
    return {
      liked_tags: parsed.liked_tags ?? [],
      disliked_tags: parsed.disliked_tags ?? [],
      logSignature: parsed.logSignature,
      settings: parsed.settings,
      entries: parsed.entries,
    }
  } catch {
    return { liked_tags: [], disliked_tags: [] }
  }
}

// A log entry as the profile reads it. earlierRatings comes with every log
// listUserMediaLog returns; optional so a caller holding bare entries still fits.
export type ProfileLogEntry = UserLogEntry & { earlierRatings?: readonly EarlierRating[] }
type LogEntry = ProfileLogEntry

// What someone chose to share, as part of the signature and kept beside it.
function settingsKey(settings: TasteProfileSettings): string {
  return [settings.logLimit ?? 'all', settings.useNotes ? 'notes' : 'no-notes'].join(':')
}

// Exactly the fields the prompt is built from, and nothing else. Timestamps and
// a row count aren't enough — rematching a title rewrites what the model reads
// while every interaction row stays as it was. Sorted, so row order can't
// register as a change. Covers the settings too, since they decide what the
// prompt contains.
export function logSignature(log: LogEntry[], settings: TasteProfileSettings): string {
  const scoped = settings.logLimit == null ? log : log.slice(0, settings.logLimit)

  const rows = scoped
    .map((entry) => {
      const { interaction, item } = entry
      return [
        item?.id ?? 0,
        item?.title ?? '',
        interaction.status,
        interaction.rating ?? '',
        interaction.disliked ?? '',
        settings.useNotes ? (interaction.notes ?? '') : '',
        ...trajectoryField(entry),
      ].join('\u0001')
    })
    .sort()
    .join('\u0002')

  return createHash('sha1')
    .update(`${settingsKey(settings)}|${rows}`)
    .digest('hex')
}

function isProfileStale(
  profile: UserTasteProfile | null,
  log: LogEntry[],
  settings: TasteProfileSettings,
): boolean {
  if (!profile) return true
  const stored = parseStoredProfile(profile)
  if (stored.logSignature === logSignature(log, settings)) return false
  if (!stored.entries || stored.settings !== settingsKey(settings)) return true
  return hasMovedOn(stored.entries, log, settings)
}

export interface EnsuredTasteProfile extends RegeneratedTasteProfile {
  regenerated: boolean
}

// Whether a profile the log has moved past can stand in for one that couldn't be
// written. Only under the same settings: one written from notes someone has since
// stopped sharing must not be used.
export function canStandIn(profile: UserTasteProfile | null, settings: TasteProfileSettings): boolean {
  return Boolean(profile?.summary) && parseStoredProfile(profile!).settings === settingsKey(settings)
}

// Regenerating costs a model call per member per source type.
export async function ensureTasteProfile(
  db: Db,
  userId: number,
  mediaType: MediaType,
  settings: TasteProfileSettings,
  request?: RequestProfile,
): Promise<EnsuredTasteProfile> {
  const [profile, entries] = await Promise.all([
    getTasteProfile(db, userId, mediaType),
    listUserMediaLog(db, userId, { type: mediaType }),
  ])
  // Keeps its own signature and fingerprints, so changes add up until it is
  // rewritten, and one standing in is tried again on the next run.
  const stored = () => ({
    summary: profile!.summary,
    ...parseStoredProfile(profile!),
    log: entries,
    regenerated: false,
  })

  if (!isProfileStale(profile, entries, settings)) return stored()

  try {
    const written = await regenerateTasteProfile(db, userId, mediaType, settings, entries, request)
    return { ...written, regenerated: true }
  } catch (error) {
    if (canStandIn(profile, settings)) {
      log.warn(`${mediaType} profile couldn't be written, using the last one`, error)
      return stored()
    }
    log.error(`${mediaType} profile couldn't be written, and there is none to use instead`, error)
    throw new GenerationError(
      `We couldn't put together a ${mediaTypeUiFor(mediaType).singular} taste profile this time. Try again in a few minutes.`,
    )
  }
}
