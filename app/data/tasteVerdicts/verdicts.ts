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
  normalizeSourceTypes,
  parseSourceTypes,
  parseTasteVerdict,
  serializeSourceTypes,
  sourcesSignature,
  VERDICT_SCHEMA,
  verdictItemFacts,
  verdictSource,
  type TasteVerdictKind,
  type VerdictPromptInput,
} from './prompt.ts'

export interface ShownTasteVerdict {
  verdict: TasteVerdictKind
  reason: string
  // Whose tastes it was judged by, in registry order.
  sourceTypes: MediaType[]
  createdAt: number
  // The log or the title has changed since, so asking again could answer
  // differently.
  stale: boolean
}

// For the detail page, so it reads only what is cheap: the stored answer, the
// stored profiles and one aggregate over the log. Whether a profile itself is
// behind the log is only known by reading the whole log, which is the ask's job.
export async function loadTasteVerdict(
  db: Db,
  userId: number,
  item: MediaItem,
  mediaType: MediaType,
): Promise<ShownTasteVerdict | null> {
  const row = await db.findOne(tasteVerdicts, { where: { user_id: userId, media_item_id: item.id } })
  const verdict = row && parseTasteVerdict(row.verdict)
  const sourceTypes = row ? parseSourceTypes(row.source_types) : []
  if (!row || !verdict || sourceTypes.length === 0) return null

  const createdAt = Number(row.created_at)
  const [profiles, logChanged] = await Promise.all([
    Promise.all(sourceTypes.map((type) => getTasteProfile(db, userId, type))),
    logChangedSince(userId, sourceTypes, createdAt),
  ])
  const signatures = profiles.map((profile) => profile && parseStoredProfile(profile).logSignature)
  const stale =
    logChanged ||
    row.item_signature !== itemSignature(verdictItemFacts(item, mediaType)) ||
    // A profile gone missing can't be the one the answer was written from.
    signatures.some((signature) => signature == null) ||
    sourcesSignature(
      signatures.map((signature, index) => ({ mediaType: sourceTypes[index], logSignature: signature! })),
    ) !== row.profile_signature

  return { verdict, reason: row.reason, sourceTypes, createdAt, stale }
}

// Raw SQL for the join the table API can't express. Asks only for rows newer
// than the answer, a range on the (user_id, updated_at) index, rather than the
// whole log's latest. A deleted entry leaves no row to date, so a removal alone
// isn't seen here — the ask still catches it, since it compares each whole
// log's signature.
async function logChangedSince(userId: number, mediaTypes: MediaType[], since: number): Promise<boolean> {
  const { rows } = await pool.query<{ changed: boolean }>(
    `select exists (
       select 1
         from user_media_interactions i
         join media_items m on m.id = i.media_item_id
        where i.user_id = $1 and i.updated_at > $3 and m.type = any($2::text[])
     ) as changed`,
    [userId, mediaTypes, since],
  )
  return rows[0]?.changed ?? false
}

export async function requestVerdict(
  input: VerdictPromptInput,
  // A short judgment asked while someone waits on the page.
  effort: 'low' | 'high' = 'low',
): Promise<{ verdict: TasteVerdictKind; reason: string }> {
  const answer = await requestStructured<{ verdict: unknown; reason: unknown }>('verdict.model', {
    model: 'claude-opus-5-5',
    // Shared with the thinking. The answer is two fields; the rest is room to
    // weigh the profiles against the title without running out mid-answer.
    max_tokens: effort === 'high' ? 16000 : 8000,
    output_config: {
      effort,
      format: { type: 'json_schema', schema: VERDICT_SCHEMA },
    },
    messages: [{ role: 'user', content: buildVerdictPrompt(input) }],
  })

  const verdict = parseTasteVerdict(answer.verdict)
  const reason = typeof answer.reason === 'string' ? answer.reason.trim() : ''
  if (!verdict || !reason) throw new Error(`verdict.model answered off the schema: ${JSON.stringify(answer)}`)
  return { verdict, reason }
}

// `beforeModelCall` is where the caller charges the daily cap: after the stored
// answer has been ruled out, so re-asking an unchanged question is free, and
// before the call, so a call that fails has still been paid for.
//
// Each chosen profile may itself be rewritten first (ensureTasteProfile), which
// is a model call of its own; those are not charged, as a recommendation run's
// aren't.
export async function askTasteVerdict(
  db: Db,
  user: User,
  item: MediaItem,
  mediaType: MediaType,
  sourceTypes: MediaType[],
  beforeModelCall: () => Promise<void>,
): Promise<void> {
  const settings = profileSettingsFor(user)
  const chosen = normalizeSourceTypes(sourceTypes)
  // The stored answer is read alongside the profiles, so an unchanged
  // question — answered from it — waits on one round trip less.
  const [profiles, stored] = await Promise.all([
    Promise.all(
      chosen.map(async (type) => ({
        mediaType: type,
        profile: await ensureTasteProfile(db, user.id, type, settings),
      })),
    ),
    db.findOne(tasteVerdicts, { where: { user_id: user.id, media_item_id: item.id } }),
  ])
  const profileSignature = sourcesSignature(
    profiles.map(({ mediaType: type, profile }) => ({
      mediaType: type,
      // The profile's own, which an out-of-date one standing in keeps: the
      // answer is then asked for again once there is a new profile.
      logSignature: profile.logSignature ?? logSignature(profile.log, settings),
    })),
  )
  const facts = verdictItemFacts(item, mediaType)
  const signature = itemSignature(facts)

  // The log too: a profile outlives small changes to it, and the examples in the
  // prompt don't.
  if (
    stored &&
    parseTasteVerdict(stored.verdict) &&
    !(await logChangedSince(user.id, chosen, Number(stored.created_at))) &&
    stored.profile_signature === profileSignature &&
    stored.item_signature === signature
  ) {
    return
  }

  await beforeModelCall()
  const { verdict, reason } = await requestVerdict({
    mediaType,
    sources: profiles.map(({ mediaType: type, profile }) =>
      verdictSource(type, profile, profile.log, settings, item),
    ),
    item: facts,
  })

  await saveTasteVerdict({
    user_id: user.id,
    media_item_id: item.id,
    verdict,
    reason,
    source_types: serializeSourceTypes(chosen),
    profile_signature: profileSignature,
    item_signature: signature,
    created_at: Date.now(),
  })
}

// An upsert, which the table API can't express: two asks racing would
// otherwise both try to create the row.
async function saveTasteVerdict(row: TasteVerdict): Promise<void> {
  await pool.query(
    `insert into taste_verdicts
       (user_id, media_item_id, verdict, reason, source_types, profile_signature, item_signature, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (user_id, media_item_id) do update set
       verdict = excluded.verdict,
       reason = excluded.reason,
       source_types = excluded.source_types,
       profile_signature = excluded.profile_signature,
       item_signature = excluded.item_signature,
       created_at = excluded.created_at`,
    [
      row.user_id,
      row.media_item_id,
      row.verdict,
      row.reason,
      row.source_types,
      row.profile_signature,
      row.item_signature,
      row.created_at,
    ],
  )
}
