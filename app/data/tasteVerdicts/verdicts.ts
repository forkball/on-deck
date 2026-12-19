import { pool, type Db } from '../db.ts'
import type { MediaType } from '../mediaItems.ts'
import { requestStructured } from '../recommendations/claude.ts'
import {
  ensureTasteProfile,
  getTasteProfile,
  logSignature,
  parseStoredProfile,
  profileSettingsFor,
} from '../recommendations/tasteProfile.ts'
import { tasteVerdicts, type MediaItem, type TasteVerdict, type User } from '../schema.ts'
import {
  buildVerdictPrompt,
  itemSignature,
  parseTasteVerdict,
  tasteExamples,
  VERDICT_SCHEMA,
  verdictItemFacts,
  type TasteVerdictKind,
} from './prompt.ts'

export interface ShownTasteVerdict {
  verdict: TasteVerdictKind
  reason: string
  createdAt: number
  // The log or the title has changed since, so asking again could answer
  // differently.
  stale: boolean
}

// For the detail page, so it reads only what is cheap: the stored answer, the
// stored profile and one aggregate over the log. Whether the profile itself is
// behind the log is only known by reading the whole log, which is the ask's job.
export async function loadTasteVerdict(
  db: Db,
  userId: number,
  item: MediaItem,
  mediaType: MediaType,
): Promise<ShownTasteVerdict | null> {
  const row = await db.findOne(tasteVerdicts, { where: { user_id: userId, media_item_id: item.id } })
  const verdict = row && parseTasteVerdict(row.verdict)
  if (!row || !verdict) return null

  const createdAt = Number(row.created_at)
  const [profile, lastLogChange] = await Promise.all([
    getTasteProfile(db, userId, mediaType),
    lastLogChangeAt(userId, mediaType),
  ])
  const stale =
    row.item_signature !== itemSignature(verdictItemFacts(item, mediaType)) ||
    (profile != null && parseStoredProfile(profile).logSignature !== row.profile_signature) ||
    (lastLogChange != null && lastLogChange > createdAt)

  return { verdict, reason: row.reason, createdAt, stale }
}

// An aggregate, which the table API can't express. A deleted entry leaves no
// row to date, so a removal alone isn't seen here — the ask still catches it,
// since it compares the whole log's signature.
async function lastLogChangeAt(userId: number, mediaType: MediaType): Promise<number | null> {
  const { rows } = await pool.query<{ last: number | null }>(
    `select max(i.updated_at) as last
       from user_media_interactions i
       join media_items m on m.id = i.media_item_id
      where i.user_id = $1 and m.type = $2`,
    [userId, mediaType],
  )
  return rows[0]?.last ?? null
}

export interface AskedTasteVerdict {
  verdict: TasteVerdictKind
  reason: string
  // False when the stored answer was still current and no model was asked.
  fresh: boolean
}

// `beforeModelCall` is where the caller charges the daily cap: after the stored
// answer has been ruled out, so re-asking an unchanged question is free, and
// before the call, so a call that fails has still been paid for.
//
// The profile may itself be rewritten first (ensureTasteProfile), which is a
// model call of its own; it is not charged, as a recommendation run's isn't.
export async function askTasteVerdict(
  db: Db,
  user: User,
  item: MediaItem,
  mediaType: MediaType,
  beforeModelCall: () => Promise<void>,
): Promise<AskedTasteVerdict> {
  const settings = profileSettingsFor(user)
  const profile = await ensureTasteProfile(db, user.id, mediaType, settings)
  const profileSignature = logSignature(profile.log, settings)
  const facts = verdictItemFacts(item, mediaType)
  const signature = itemSignature(facts)

  const stored = await db.findOne(tasteVerdicts, { where: { user_id: user.id, media_item_id: item.id } })
  const storedVerdict = stored && parseTasteVerdict(stored.verdict)
  if (
    stored &&
    storedVerdict &&
    stored.profile_signature === profileSignature &&
    stored.item_signature === signature
  ) {
    return { verdict: storedVerdict, reason: stored.reason, fresh: false }
  }

  await beforeModelCall()
  const answer = await requestStructured<{ verdict: unknown; reason: unknown }>('verdict.model', {
    model: 'claude-opus-5-5',
    // Shared with the thinking. The answer is two fields; the rest is room to
    // weigh the profile against the title without running out mid-answer.
    max_tokens: 8000,
    output_config: {
      // A short judgment asked while someone waits on the page.
      effort: 'low',
      format: { type: 'json_schema', schema: VERDICT_SCHEMA },
    },
    // A declined request is re-run on a model chosen by the decline's category,
    // rather than leaving the member with an error.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    messages: [
      {
        role: 'user',
        content: buildVerdictPrompt({
          mediaType,
          profile,
          examples: tasteExamples(profile.log, settings, item.id),
          item: facts,
        }),
      },
    ],
  })

  const verdict = parseTasteVerdict(answer.verdict)
  const reason = typeof answer.reason === 'string' ? answer.reason.trim() : ''
  if (!verdict || !reason) throw new Error(`verdict.model answered off the schema: ${JSON.stringify(answer)}`)

  await saveTasteVerdict({
    user_id: user.id,
    media_item_id: item.id,
    verdict,
    reason,
    profile_signature: profileSignature,
    item_signature: signature,
    created_at: Date.now(),
  })
  return { verdict, reason, fresh: true }
}

// An upsert, which the table API can't express: two asks racing would
// otherwise both try to create the row.
async function saveTasteVerdict(row: TasteVerdict): Promise<void> {
  await pool.query(
    `insert into taste_verdicts
       (user_id, media_item_id, verdict, reason, profile_signature, item_signature, created_at)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (user_id, media_item_id) do update set
       verdict = excluded.verdict,
       reason = excluded.reason,
       profile_signature = excluded.profile_signature,
       item_signature = excluded.item_signature,
       created_at = excluded.created_at`,
    [
      row.user_id,
      row.media_item_id,
      row.verdict,
      row.reason,
      row.profile_signature,
      row.item_signature,
      row.created_at,
    ],
  )
}
