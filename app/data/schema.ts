import { column as c, table } from 'remix/data-table'
import type { TableRow } from 'remix/data-table'

// Every media type a row can be, in the registry's order. Defined here rather
// than in app/mediaTypes.ts because the columns below need it and the registry
// imports routes.ts; mediaTypes.ts takes it from here as ACTIVE_MEDIA_TYPES.
export const MEDIA_TYPES = ['movie', 'tv', 'book', 'game'] as const

export const users = table({
  name: 'users',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    email: c.text().notNull().unique(),
    password_hash: c.text().notNull(),
    // Doubles as the login handle alongside email — see auth/login/controller.tsx.
    display_name: c.text().notNull().unique(),
    bio: c.text(),
    steam_id: c.text(),
    // What Steam calls the linked account, for a settings page that would
    // otherwise show seventeen digits. Nullable and always optional: every
    // reader falls back to steam_id, since this is only ever a nicer label for
    // an id that already works.
    steam_persona: c.text().nullable(),
    // A Letterboxd member name, not a linked account: the RSS feed it reads is
    // public, so nothing proves the person typing it owns it. Hence no unique
    // index, where steam_id has one.
    letterboxd_username: c.text(),
    // Throttles the feed fetch — not a watermark over what has been seen. See
    // syncLetterboxdDiary for why the entries themselves are always re-read.
    letterboxd_synced_at: c.integer().nullable(),
    // When the diary was connected, and so the point the feed speaks from:
    // entries published after it are followed, entries before it are history
    // the CSV import exists for. Null for anyone connected before this existed.
    letterboxd_connected_at: c.integer().nullable(),
    // What the last sync saw of the feed: the oldest entry it showed, and how
    // many <item>s it carried in total, lists included. Together they let the
    // next sync tell a feed that was truncated from one that shrank — see
    // feedCoverage, and the 20260920120000 migration for why the current fetch
    // cannot answer that on its own.
    letterboxd_feed_floor: c.integer().nullable(),
    letterboxd_feed_items: c.integer().nullable(),
    // Gates the bio and media log behind a follow (see follows.ts,
    // canViewProfile) — everyone still sees the name and follow counts.
    is_private: c.boolean().notNull().default(false),
    is_admin: c.boolean().notNull().default(false),
    profile_log_limit: c.integer().nullable(),
    profile_use_notes: c.boolean().notNull().default(true),
    // A country code for the "where to watch" list, chosen by the member. Null
    // means guess from the browser's language — see watchRegion.ts.
    watch_region: c.text().nullable(),
    // The order the media-type tabs come in, comma-separated — see
    // parseMediaOrder in app/mediaTypes.ts. Null means the registry's order.
    media_order: c.text().nullable(),
    // The title worn on the profile, as two keys into the catalog in
    // app/data/profileTitles/catalog.ts — see the 20261011120000 migration.
    title_adjective: c.text().nullable(),
    title_noun: c.text().nullable(),
    // Which login cookies are still good — see app/middleware/auth.ts and the
    // 20261112120000 migration. Bumped whenever the password changes.
    session_version: c.integer().notNull().default(0),
    created_at: c.integer().notNull(),
  },
})

export const mediaItems = table({
  name: 'media_items',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    type: c.enum(MEDIA_TYPES).notNull(),
    external_source: c.text().notNull(),
    external_id: c.text().notNull(),
    title: c.text().notNull(),
    // jsonb, so Postgres validates on write and the GIN index answers
    // containment queries. Shape: app/data/mediaMetadata.ts.
    metadata: c.json().notNull(),
    popularity_score: c.decimal(10, 2),
    created_at: c.integer().notNull(),
  },
})

// Streaming availability for a movie or show, every country at once. Refetched
// on a clock, unlike metadata — see watchProviders.ts and the migration.
/** @public Read and written in raw SQL by its table name, which an import checker can't see. */
export const mediaWatchProviders = table({
  name: 'media_watch_providers',
  primaryKey: ['media_item_id'],
  columns: {
    media_item_id: c.integer().notNull().references('media_items', 'id'),
    regions: c.json().notNull(),
    fetched_at: c.integer().notNull(),
  },
})

// Every status a log row can hold, in the order the picker offers them. Shared
// so the form parsers and the picker can't drift from the column.
//
// `not_interested` is a rejection, not a stage of consuming something — it's how
// the recommendation pipeline is told "stop suggesting this".
export const INTERACTION_STATUSES = ['want_to_consume', 'in_progress', 'consumed', 'not_interested'] as const

export const userMediaInteractions = table({
  name: 'user_media_interactions',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'),
    media_item_id: c.integer().notNull().references('media_items', 'id'),
    status: c.enum(INTERACTION_STATUSES).notNull(),
    // Explicitly nullable, because null is a value this column means something
    // by: unrated, as opposed to rated. Without it the row type says `number`
    // and a write clearing the rating doesn't typecheck.
    rating: c.decimal(3, 1).nullable(),
    // The third answer to the rating question, alongside a score and silence.
    // Mutually exclusive with `rating`, so true here always means rating is
    // null. Nullable for the same reason: null is "hasn't said", not false.
    disliked: c.boolean().nullable(),
    // Nullable for the third time, and for the same reason: the column has
    // always accepted null, but typing it `string` forced every caller to write
    // `?? undefined` to satisfy tsc — and a key that is present but undefined is
    // written as NULL, so the workaround silently cleared notes.
    notes: c.text().nullable(),
    consumed_at: c.integer(),
    // Which system created this row: 'letterboxd-feed', 'steam', 'manual', or
    // an importer's own name for a staged CSV. Nullable because every row
    // written before it existed has no answer, and because null is the value
    // the delete pass refuses to act on — see INTERACTION_SOURCES.
    source: c.text().nullable(),
    // For a feed-synced row, when the diary entry behind it was published.
    // Nullable: only the feed sync has one to give.
    source_entry_at: c.integer().nullable(),
    created_at: c.integer().notNull(),
    updated_at: c.integer().notNull(),
  },
})

// The times through a title before the latest, which is the interaction's own
// — see the 20261231120000 migration. Rating, disliked and notes follow the
// same rules as on user_media_interactions.
export const earlierConsumptions = table({
  name: 'earlier_consumptions',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    interaction_id: c.integer().notNull().references('user_media_interactions', 'id'),
    consumed_at: c.integer().nullable(),
    rating: c.decimal(3, 1).nullable(),
    disliked: c.boolean().nullable(),
    notes: c.text().nullable(),
    created_at: c.integer().notNull(),
  },
})

// Not an enum column: the set grows with every importer, and a check
// constraint would make adding one a migration. Named here so the writers and
// the delete pass agree on the spelling, which is the only thing that matters.
//
// 'letterboxd' and 'letterboxd-feed' are deliberately different sources for
// the same website. The CSV export is a snapshot someone uploaded once; the
// feed is a live window that can be checked again. Only the second can support
// "this is gone now", so only the second is ever deleted from.
export const INTERACTION_SOURCES = {
  manual: 'manual',
  letterboxdFeed: 'letterboxd-feed',
  steam: 'steam',
} as const

export const userTasteProfiles = table({
  name: 'user_taste_profiles',
  primaryKey: ['user_id', 'media_type'],
  columns: {
    user_id: c.integer().notNull().references('users', 'id'),
    media_type: c.enum(MEDIA_TYPES).notNull(),
    profile: c.text().notNull().default('{}'), // JSON string: { liked_tags: string[], disliked_tags: string[] }
    summary: c.text(),
    updated_at: c.integer().notNull(),
  },
})

export const recommendationJobs = table({
  name: 'recommendation_jobs',
  columns: {
    id: c.text().primaryKey(),
    user_id: c.integer().notNull().references('users', 'id'),
    // queued | running | done | failed
    status: c.text().notNull(),
    params: c.text().notNull(),
    checkpoint: c.text(),
    claimed_at: c.integer(),
    attempts: c.integer().notNull(),
    phases: c.text().notNull(),
    phase: c.text().notNull(),
    run_id: c.integer(),
    // Set instead of run_id when the catalog wouldn't answer — see unconfirmed.ts.
    unconfirmed_run_id: c.integer(),
    // Set instead of run_id by a job that ranked a list — see data/rankings/.
    ranking_id: c.integer(),
    pruned_oldest_run: c.integer().notNull(),
    error: c.text(),
    timings: c.text(),
    created_at: c.integer().notNull(),
    updated_at: c.integer().notNull(),
    // When a retry may be claimed — see the 20261008120000 migration.
    retry_at: c.integer(),
  },
})

export const recommendationRuns = table({
  name: 'recommendation_runs',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'), // the requester
    // What was recommended, independent of which profiles it drew on
    // (sourceTypes). MAX_RUNS_PER_USER is scoped per media_type.
    media_type: c.enum(MEDIA_TYPES).notNull(),
    created_at: c.integer().notNull(),
    name: c.text(),
    params: c.text().notNull().default('{}'),
    // An "I'm feeling lucky" run: one pick, no filters, once a day. Ordinary in
    // every other respect, which is why it is a flag here rather than a table of
    // its own — see the 20260821120000 migration.
    is_lucky: c.boolean().notNull().default(false),
    timings: c.text(),
    // The model's picks no catalog entry could be found for, as JSON — see
    // data/recommendations/unmatched.ts and the 20261006120000 migration.
    unmatched_picks: c.text().notNull().default('[]'),
  },
})

// How runs went, with no user and no titles — see the 20261223120000 migration.
export const runMetrics = table({
  name: 'run_metrics',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    created_at: c.integer().notNull(),
    media_type: c.enum(MEDIA_TYPES).notNull(),
    member_count: c.integer().notNull(),
    outcome: c.enum(['run', 'unconfirmed', 'retried', 'failed']).notNull(),
    timings: c.text().notNull(),
    tally: c.text(),
  },
})

export const recommendationRunUsage = table({
  name: 'recommendation_run_usage',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'),
    created_at: c.integer().notNull(),
  },
})

export const profileRebuildUsage = table({
  name: 'profile_rebuild_usage',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'),
    created_at: c.integer().notNull(),
  },
})

// How likely a member is to enjoy a title, strongest first. The labels a
// member reads are in app/data/tasteVerdicts/prompt.ts.
export const TASTE_VERDICTS = ['love', 'like', 'mixed', 'skip'] as const

export const tasteVerdicts = table({
  name: 'taste_verdicts',
  primaryKey: ['user_id', 'media_item_id'],
  columns: {
    user_id: c.integer().notNull().references('users', 'id'),
    media_item_id: c.integer().notNull().references('media_items', 'id'),
    verdict: c.enum(TASTE_VERDICTS).notNull(),
    reason: c.text().notNull(),
    source_types: c.text().notNull(),
    profile_signature: c.text().notNull(),
    item_signature: c.text().notNull(),
    created_at: c.integer().notNull(),
  },
})

export const tasteVerdictUsage = table({
  name: 'taste_verdict_usage',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'),
    created_at: c.integer().notNull(),
  },
})

export const luckyDrawUsage = table({
  name: 'lucky_draw_usage',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'),
    created_at: c.integer().notNull(),
  },
})

export const CHAT_PLATFORMS = ['discord', 'telegram'] as const

export type ChatPlatform = (typeof CHAT_PLATFORMS)[number]

export const chatAccounts = table({
  name: 'chat_accounts',
  primaryKey: ['platform', 'external_id'],
  columns: {
    platform: c.enum(CHAT_PLATFORMS).notNull(),
    external_id: c.text().notNull(),
    user_id: c.integer().notNull().references('users', 'id'),
    name: c.text().notNull(),
    linked_at: c.integer().notNull(),
  },
})

export const chatLinkCodes = table({
  name: 'chat_link_codes',
  primaryKey: ['user_id', 'platform'],
  columns: {
    user_id: c.integer().notNull().references('users', 'id'),
    platform: c.enum(CHAT_PLATFORMS).notNull(),
    code_hash: c.text().notNull(),
    expires_at: c.integer().notNull(),
  },
})

export const chatReplies = table({
  name: 'chat_replies',
  primaryKey: ['job_id'],
  columns: {
    job_id: c.text().notNull().references('recommendation_jobs', 'id'),
    target: c.json().notNull(),
    attempts: c.integer().notNull(),
    next_attempt_at: c.integer().notNull(),
  },
})

export const recommendationRunMembers = table({
  name: 'recommendation_run_members',
  primaryKey: ['run_id', 'user_id'],
  columns: {
    run_id: c.integer().notNull().references('recommendation_runs', 'id'),
    user_id: c.integer().notNull().references('users', 'id'),
  },
})

// What was asked of the model and what it said back — see the migration for why
// this is a table rather than a log line.
export const generationTranscripts = table({
  name: 'generation_transcripts',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'),
    job_id: c.text(),
    run_id: c.integer(),
    media_type: c.text().notNull(),
    params: c.text().notNull(),
    prompt: c.text().notNull(),
    response: c.text().notNull(),
    tally: c.text(),
    created_at: c.integer().notNull(),
  },
})

// The model's answer when the catalog couldn't be reached — see the migration for
// why these don't live in recommendation_runs.
export const unconfirmedRuns = table({
  name: 'unconfirmed_runs',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'),
    media_type: c.text().notNull(),
    params: c.text().notNull(),
    picks: c.text().notNull(),
    reason: c.text().notNull(),
    created_at: c.integer().notNull(),
    // From a lucky draw — see the 20261007120000 migration.
    is_lucky: c.boolean().notNull().default(false),
  },
})

export const userRecommendations = table({
  name: 'user_recommendations',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    run_id: c.integer().notNull().references('recommendation_runs', 'id'),
    media_item_id: c.integer().notNull().references('media_items', 'id'),
    reason: c.text().notNull(),
    rank: c.integer().notNull(),
  },
})

// A list someone asked to have put in order, and who it was for — see
// data/rankings/.
export const listRankings = table({
  name: 'list_rankings',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'), // the requester
    created_at: c.integer().notNull(),
  },
})

export const listRankingMembers = table({
  name: 'list_ranking_members',
  primaryKey: ['ranking_id', 'user_id'],
  columns: {
    ranking_id: c.integer().notNull().references('list_rankings', 'id'),
    user_id: c.integer().notNull().references('users', 'id'),
  },
})

export const listRankingEntries = table({
  name: 'list_ranking_entries',
  primaryKey: ['ranking_id', 'media_item_id'],
  columns: {
    ranking_id: c.integer().notNull().references('list_rankings', 'id'),
    media_item_id: c.integer().notNull().references('media_items', 'id'),
    rank: c.integer().notNull(),
    score: c.integer().notNull(),
    // { "<user id>": score }
    member_scores: c.json().notNull(),
    reason: c.text().notNull(),
  },
})

// A CSV upload held between matching and the log — see the 20260818120000
// migration for why matching results need somewhere to live.
// A batch's life: the worker matches it, the member reviews it, then it is
// saved into the log. `saving` is never seen from outside — it is set inside
// the transaction saveBatch writes the log in, as the conditional claim that
// stops a second save, and that transaction either commits it on to `done` or
// rolls it back to `review`. `failed` is matching that gave up.
export const IMPORT_BATCH_STATUSES = ['matching', 'review', 'saving', 'done', 'failed'] as const
export type ImportBatchStatus = (typeof IMPORT_BATCH_STATUSES)[number]

export const importBatches = table({
  name: 'import_batches',
  columns: {
    id: c.text().primaryKey(),
    user_id: c.integer().notNull().references('users', 'id'),
    media_type: c.enum(MEDIA_TYPES).notNull(),
    source: c.text().notNull(),
    status: c.enum(IMPORT_BATCH_STATUSES).notNull(),
    total_rows: c.integer().notNull().default(0),
    matched_rows: c.integer().notNull().default(0),
    // keep | take — what a conflicting row does by default.
    conflict_choice: c.text().notNull().default('keep'),
    error: c.text(),
    claimed_at: c.integer().nullable(),
    created_at: c.integer().notNull(),
    updated_at: c.integer().notNull(),
    completed_at: c.integer().nullable(),
  },
})

export const importRows = table({
  name: 'import_rows',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    batch_id: c.text().notNull().references('import_batches', 'id'),
    row_index: c.integer().notNull(),
    raw_title: c.text().notNull(),
    raw_year: c.integer().nullable(),
    // Nullable for the same reason user_media_interactions.rating is: null is
    // "unrated", which a blank cell in an export genuinely means.
    rating: c.decimal(3, 1).nullable(),
    disliked: c.boolean().nullable(),
    notes: c.text().nullable(),
    consumed_at: c.integer().nullable(),
    log_status: c.text().notNull().default('consumed'),
    author: c.text().nullable(),
    isbn: c.text().nullable(),
    // See RowState in app/data/imports/classify.ts.
    state: c.text().notNull().default('pending'),
    reason: c.text(),
    year_delta: c.integer().nullable(),
    matched_external_id: c.text(),
    media_item_id: c.integer().nullable(),
    // Same-titled films a no-year row could have meant. See the migration and
    // inlineAlternates in app/data/imports/classify.ts.
    alternates: c.json().nullable(),
    // Which one-tap accept confirmed the row, so unticking it can put back
    // exactly those, or `remembered` (a past import's answer). See the migration.
    accepted_by: c.text(),
    // The match before a repoint, restored by undo. See the migration.
    previous_match: c.json().nullable(),
    created_at: c.integer().notNull(),
    updated_at: c.integer().notNull(),
  },
})

// Titles earned, kept once earned — see the 20261011120000 migration.
export const userTitles = table({
  name: 'user_titles',
  primaryKey: ['user_id', 'title_key'],
  columns: {
    user_id: c.integer().notNull().references('users', 'id'),
    title_key: c.text().notNull(),
    unlocked_at: c.integer().notNull(),
  },
})

// Runtime state for the flags defined in app/data/featureFlags/catalog.ts —
// how far each is rolled out, and who is switched on or off by hand. See the
// 20261211120000 migration.
export const featureFlags = table({
  name: 'feature_flags',
  primaryKey: ['key'],
  columns: {
    key: c.text().notNull(),
    rollout_percent: c.integer().notNull().default(0),
    // When a release last found this flag in the catalog — see
    // db/retire-flags.ts.
    last_defined_at: c.integer().notNull(),
  },
})

// Read and written only by name in raw SQL (featureFlags/flags.ts), which
// knip can't see.
/** @public */
export const featureFlagUsers = table({
  name: 'feature_flag_users',
  primaryKey: ['flag_key', 'user_id'],
  columns: {
    flag_key: c.text().notNull().references('feature_flags', 'key'),
    user_id: c.integer().notNull().references('users', 'id'),
    enabled: c.boolean().notNull(),
    assigned_at: c.integer().notNull(),
  },
})

export const userFollows = table({
  name: 'user_follows',
  primaryKey: ['follower_id', 'followed_id'],
  columns: {
    follower_id: c.integer().notNull().references('users', 'id'),
    followed_id: c.integer().notNull().references('users', 'id'),
    created_at: c.integer().notNull(),
  },
})

export const notifications = table({
  name: 'notifications',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'), // recipient
    actor_user_id: c.integer().notNull().references('users', 'id'), // who did the thing
    // 'recommendation' | 'ranking' | 'follow' | 'title'. The first sets run_id,
    // the second ranking_id, the last unlocked_titles. A title notification is
    // its own actor.
    type: c.text().notNull(),
    run_id: c.integer(),
    ranking_id: c.integer(),
    unlocked_titles: c.json().nullable(),
    read_at: c.integer(),
    created_at: c.integer().notNull(),
  },
})

// Reset links emailed by "Forgot your password?" — see app/data/passwordResets/.
// The token itself is never stored, only its hash.
export const passwordResetTokens = table({
  name: 'password_reset_tokens',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    user_id: c.integer().notNull().references('users', 'id'),
    token_hash: c.text().notNull().unique(),
    created_at: c.integer().notNull(),
    expires_at: c.integer().notNull(),
    used_at: c.integer().nullable(),
    // Where it was asked for from, for the per-IP cap — see the
    // 20261113120000 migration.
    requested_ip: c.text().nullable(),
  },
})

export type User = TableRow<typeof users>
export type MediaItem = TableRow<typeof mediaItems>
export type UserMediaInteraction = TableRow<typeof userMediaInteractions>
export type UserTasteProfile = TableRow<typeof userTasteProfiles>
export type ChatAccount = TableRow<typeof chatAccounts>
export type TasteVerdict = TableRow<typeof tasteVerdicts>
export type UnconfirmedRun = TableRow<typeof unconfirmedRuns>
export type RecommendationRun = TableRow<typeof recommendationRuns>
export type RecommendationJob = TableRow<typeof recommendationJobs>
export type ImportBatch = TableRow<typeof importBatches>
export type ImportRow = TableRow<typeof importRows>
