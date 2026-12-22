// Asks whether themes and people make better recommendations, before either is
// built into the app. Writes one member's profile and picks both ways, today's
// prompt and the same prompt plus what stands out in their log, then lists the
// picks unlabelled so they can be judged without knowing which is which.
//
//   npm run compare:profiles -- --user=<display name> [--type=movie] [--rounds=3] [--production]
//
// Reads only: every connection is opened read-only, so Postgres refuses a write.
// It does spend on the model. Titles, and notes if the member allows them, go to
// Claude exactly as a real run sends them; the tagging call never sees notes.
//
// Delete once the comparison has been read and the decision made.

import { randomInt } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'

import { describeSignals, findSignals } from './compare-profiles/signals.ts'
import { TAGS, VOCABULARY_VERSION } from './compare-profiles/vocabulary.ts'

const { values: args } = parseArgs({
  options: {
    user: { type: 'string' },
    type: { type: 'string', default: 'movie' },
    rounds: { type: 'string', default: '3' },
    production: { type: 'boolean', default: false },
  },
})

const connection = args.production ? process.env.PRODUCTION_DATABASE_URL : process.env.DATABASE_URL
if (!connection) throw new Error(`${args.production ? 'PRODUCTION_DATABASE_URL' : 'DATABASE_URL'} is not set`)
if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set')
if (!args.user) throw new Error('--user=<display name> is required')
const rounds = Number(args.rounds)
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) throw new Error('--rounds must be 1 to 10')

// Ahead of the imports below: the app's pool reads both when its module loads.
process.env.DATABASE_URL = connection
process.env.PGOPTIONS = '-c default_transaction_read_only=on -c statement_timeout=15s'

const { db, pool } = await import('../app/data/db.ts')
const { users } = await import('../app/data/schema.ts')
const { displayLabel } = await import('../app/data/users.ts')
const { listUserMediaLog } = await import('../app/data/mediaItems.ts')
const { parseMediaMetadata } = await import('../app/data/mediaMetadata.ts')
const { sameWorkKey } = await import('../app/data/titles.ts')
const { parseMediaType, mediaTypeUiFor } = await import('../app/mediaTypes.ts')
const { getCatalogProvider } = await import('../app/data/catalog/provider.ts')
const { requestStructured } = await import('../app/data/recommendations/claude.ts')
const { buildExclusions } = await import('../app/data/recommendations/exclusions.ts')
const { requestPicks, toTasteSummary } = await import('../app/data/recommendations/picks.ts')
const { TARGET_COUNT } = await import('../app/data/recommendations/generate.ts')
const { buildProfilePrompt, profilePromptRows, profileSettingsFor, requestProfile } =
  await import('../app/data/recommendations/tasteProfile.ts')

type Log = Awaited<ReturnType<typeof listUserMediaLog>>

const OUT_DIR = 'tmp/compare-profiles'
const TAG_BATCH = 20
const MODEL_CALLS_AT_ONCE = 6
const LOOKUPS_AT_ONCE = 8
const OVERVIEW_LIMIT = 600

const mediaType = parseMediaType(args.type)
if (!mediaType) throw new Error(`Unknown --type: ${args.type}`)

async function inParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values()
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (const item of queue) await work(item)
    }),
  )
}

// Search results carry no film or TV credits, so a title nobody has opened has
// none stored. Looked up here for this run only; nothing is saved.
async function withCredits(log: Log): Promise<Log> {
  if (mediaType !== 'movie' && mediaType !== 'tv') return log
  if (!process.env.TMDB_API_KEY) {
    console.warn('TMDB_API_KEY is not set: using only the credits already stored.')
    return log
  }
  const provider = getCatalogProvider(mediaType)
  const filled = new Map<number, unknown>()
  let failed = 0
  const missing = log.flatMap(({ item }) =>
    item &&
    item.external_source === provider.sourceName &&
    parseMediaMetadata(item.metadata).enrichedAt == null
      ? [item]
      : [],
  )
  await inParallel(missing, LOOKUPS_AT_ONCE, async (item) => {
    const found = await provider.getById(item.external_id).catch(() => null)
    if (!found) {
      failed++
      return
    }
    const { creator, creators, cast } = found
    filled.set(item.id, { ...parseMediaMetadata(item.metadata), creator, creators, cast })
  })
  console.log(`Credits: looked up ${missing.length}, ${failed} failed`)
  return log.map((entry) =>
    entry.item && filled.has(entry.item.id)
      ? { ...entry, item: { ...entry.item, metadata: filled.get(entry.item.id) } }
      : entry,
  )
}

async function tagTitles(log: Log): Promise<Map<number, string[]>> {
  const cachePath = `${OUT_DIR}/tags-${args.production ? 'production' : 'local'}-v${VOCABULARY_VERSION}.json`
  const cached = await readFile(cachePath, 'utf8').then(
    (text) => JSON.parse(text) as [number, string[]][],
    () => [],
  )
  const tags = new Map(cached)
  const untagged = log.flatMap(({ item }) => (item && !tags.has(item.id) ? [item] : []))
  const batches = Array.from({ length: Math.ceil(untagged.length / TAG_BATCH) }, (_, i) =>
    untagged.slice(i * TAG_BATCH, (i + 1) * TAG_BATCH),
  )
  const allowed = new Set(TAGS)
  let failed = 0

  await inParallel(batches, MODEL_CALLS_AT_ONCE, async (batch) => {
    const titles = batch.map((item) => {
      const meta = parseMediaMetadata(item.metadata)
      return {
        id: item.id,
        title: item.title,
        year: meta.releaseYear,
        by: meta.creator,
        genres: meta.tags,
        description: meta.overview?.slice(0, OVERVIEW_LIMIT) ?? null,
      }
    })
    try {
      const { results } = await requestStructured<{
        results: { id: number; known: boolean; tags: string[] }[]
      }>('compare.tags', {
        model: 'claude-sonnet-5-5',
        max_tokens: 12000,
        output_config: {
          effort: 'low',
          format: {
            type: 'json_schema',
            schema: {
              type: 'object',
              additionalProperties: false,
              required: ['results'],
              properties: {
                results: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['id', 'known', 'tags'],
                    properties: {
                      id: { type: 'integer' },
                      known: { type: 'boolean' },
                      tags: { type: 'array', items: { type: 'string', enum: TAGS } },
                    },
                  },
                },
              },
            },
          },
        },
        messages: [
          {
            role: 'user',
            content:
              `Tag each of these ${mediaTypeUiFor(mediaType!).plural} with the themes, moods and styles that ` +
              `are central to it: usually 4 to 8, and never one that is only incidental. Return every id once. ` +
              `If you don't recognise a title and its description is missing or too thin to judge from, set ` +
              `"known" to false and return no tags; don't guess from the title.\n\n${JSON.stringify(titles, null, 2)}`,
          },
        ],
      })
      const ids = new Set(batch.map((item) => item.id))
      for (const result of results) {
        if (!ids.has(result.id)) continue
        tags.set(result.id, result.known ? result.tags.filter((tag) => allowed.has(tag)) : [])
      }
    } catch (error) {
      failed += batch.length
      console.warn(`A tagging batch failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  })

  await writeFile(cachePath, JSON.stringify([...tags]))
  if (failed > untagged.length / 5) {
    throw new Error(
      `${failed} of ${untagged.length} titles couldn't be tagged. Run again: finished ones are kept.`,
    )
  }
  return tags
}

function overlap(a: string[], b: string[]): number {
  const keys = new Set(a.map(sameWorkKey))
  return b.filter((title) => keys.has(sameWorkKey(title))).length
}

// The average over every pair, or null with nothing to compare.
function averageOverlap(pairs: [string[], string[]][]): number | null {
  if (pairs.length === 0) return null
  return pairs.reduce((sum, [a, b]) => sum + overlap(a, b), 0) / pairs.length
}

async function main(type: NonNullable<typeof mediaType>) {
  await mkdir(OUT_DIR, { recursive: true })
  const user = await db.findOne(users, { where: { display_name: args.user! } })
  if (!user) throw new Error(`No member called ${args.user}`)
  const settings = profileSettingsFor(user)

  const log = await listUserMediaLog(db, user.id, { type })
  if (log.length === 0) throw new Error(`${args.user} has no ${mediaTypeUiFor(type).plural} logged`)
  // The member's limit covers the signals as well as the rows.
  const scoped = await withCredits(settings.logLimit == null ? log : log.slice(0, settings.logLimit))
  const tags = await tagTitles(scoped)
  const signals = describeSignals(findSignals(scoped, tags))
  if (!signals) throw new Error('Nothing stands out in this log, so both sides would be the same.')
  const tagged = scoped.filter(({ item }) => item && (tags.get(item.id)?.length ?? 0) > 0).length
  console.log(`${scoped.length} entries, ${tagged} with tags. Writing profiles and picks…`)

  const today = buildProfilePrompt(profilePromptRows(scoped, settings), type, settings)
  const withSignals =
    `${today}\n\nCounted across the entries above, this is what they rate above and below their own average. ` +
    `Use it for patterns the titles alone don't show. People are clues to a sensibility, not the taste itself, ` +
    `and cast is the weakest clue here:\n${JSON.stringify(signals, null, 2)}`

  const { titles: excluded } = buildExclusions([log])
  const logged = new Set(log.map(({ item }) => sameWorkKey(item?.title ?? '')))

  async function runSide(prompt: string, extra: object) {
    const profile = await requestProfile(prompt)
    const member = { label: displayLabel(user!), ...toTasteSummary(profile), ...extra }
    const { picks } = await requestPicks([member], excluded, {}, type, [type])
    const fresh = picks.filter((pick) => !logged.has(sameWorkKey(pick.title)))
    return { profile, picks: fresh.slice(0, TARGET_COUNT) }
  }

  const results = await Promise.all(
    Array.from({ length: rounds }, async () => {
      const [before, after] = await Promise.all([
        runSide(today, {}),
        runSide(withSignals, {
          stands_out: signals,
          stands_out_note: 'Clues to a sensibility. Do not fill the list with these people’s other work.',
        }),
      ])
      return { before, after, newIsA: randomInt(2) === 0 }
    }),
  )

  const list = (side: (typeof results)[number]['before']) =>
    side.picks.map((pick) => `- [ ] ${pick.title} (${pick.year})`).join('\n')
  const ballot = results.map(
    ({ before, after, newIsA }, i) =>
      `## Round ${i + 1}\n\n### List A\n\n${list(newIsA ? after : before)}\n\n` +
      `### List B\n\n${list(newIsA ? before : after)}\n\nBetter list (A, B or same):\n`,
  )

  const titlesOf = (side: 'before' | 'after') =>
    results.map((result) => result[side].picks.map((p) => p.title))
  const [before, after] = [titlesOf('before'), titlesOf('after')]
  const pairsWithin = (lists: string[][]) =>
    lists.flatMap((a, i) => lists.slice(i + 1).map((b): [string[], string[]] => [a, b]))

  const stem = `${OUT_DIR}/${type}-${Date.now()}`
  await writeFile(
    `${stem}-ballot.md`,
    `# Which list would you rather have?\n\nTick each title you'd want to try, then name the better list. ` +
      `Leave the key file closed until you've finished.\n\n${ballot.join('\n')}`,
  )
  await writeFile(
    `${stem}-key.json`,
    JSON.stringify(
      {
        newPromptIs: results.map(({ newIsA }) => (newIsA ? 'A' : 'B')),
        // If the two prompts share about as many titles as two runs of one prompt
        // do, the signals are changing little beyond the model's own variation.
        averageSharedTitles: {
          betweenPrompts: averageOverlap(
            before.flatMap((a) => after.map((b): [string[], string[]] => [a, b])),
          ),
          withinToday: averageOverlap(pairsWithin(before)),
          withinNew: averageOverlap(pairsWithin(after)),
        },
        signals,
        rounds: results,
      },
      null,
      2,
    ),
  )
  console.log(`Judge this first: ${stem}-ballot.md\nThen open the key:  ${stem}-key.json`)
}

try {
  await main(mediaType)
} finally {
  await pool.end()
}
