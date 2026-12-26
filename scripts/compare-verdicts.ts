// Asks "Would I like this?" about titles a member has already rated, once as the
// app does and once without who made or stars in them, and prints both beside the
// rating they gave.
//
//   node --env-file=.env --import remix/node-tsx scripts/compare-verdicts.ts <email> [count] [--production]
//
// Two model calls a title. The database is only read.
//
// Delete once the comparison has been made.

const args = process.argv.slice(2).filter((arg) => arg !== '--production')
const [email, count = '8'] = args
const limit = Number(count)
if (!email || !Number.isInteger(limit) || limit < 1) {
  console.error('Usage: compare-verdicts.ts <email> [count] [--production]')
  process.exit(1)
}

if (process.argv.includes('--production')) {
  if (!process.env.PRODUCTION_DATABASE_URL) {
    console.error('PRODUCTION_DATABASE_URL is not set.')
    process.exit(1)
  }
  process.env.DATABASE_URL = process.env.PRODUCTION_DATABASE_URL
}
// Refused by Postgres itself, whatever the code below calls.
process.env.PGOPTIONS = '-c default_transaction_read_only=on'

// Imported after the lines above, since the app's pool reads the URL on import.
const { db, pool } = await import('../app/data/db.ts')
const { listUserMediaLog } = await import('../app/data/mediaItems.ts')
const { getTasteProfile, parseStoredProfile, profileSettingsFor } =
  await import('../app/data/recommendations/tasteProfile.ts')
const { users } = await import('../app/data/schema.ts')
const { verdictItemFacts, verdictSource } = await import('../app/data/tasteVerdicts/prompt.ts')
const { requestVerdict } = await import('../app/data/tasteVerdicts/verdicts.ts')

try {
  const user = await db.findOne(users, { where: { email } })
  if (!user) throw new Error(`No member with the email ${email}.`)
  const settings = profileSettingsFor(user)

  const [log, stored] = await Promise.all([
    listUserMediaLog(db, user.id, { type: 'movie' }),
    getTasteProfile(db, user.id, 'movie'),
  ])
  if (!stored) throw new Error('They have no movie taste profile yet: ask about a movie in the app first.')
  const profile = { summary: stored.summary, ...parseStoredProfile(stored) }

  const cases = log
    .flatMap(({ item, interaction }) =>
      item && (interaction.rating != null || interaction.disliked)
        ? [{ item, interaction, source: verdictSource('movie', profile, log, settings, item) }]
        : [],
    )
    // With nobody in common the two prompts differ by little.
    .filter(({ source }) => source.people.length > 0)
    // The ends of the scale too, not only whatever was logged last.
    .sort((a, b) => (a.interaction.rating ?? 0) - (b.interaction.rating ?? 0))
  const step = Math.max(1, (cases.length - 1) / Math.max(1, limit - 1))
  const chosen = cases.filter((_, index) =>
    Array.from({ length: limit }, (__, n) => Math.round(n * step)).includes(index),
  )
  console.log(
    `${cases.length} of their rated movies share someone with another. Asking about ${chosen.length}.`,
  )

  for (const { item, interaction, source } of chosen) {
    const facts = verdictItemFacts(item, 'movie')
    const [withPeople, without] = await Promise.all([
      requestVerdict({ mediaType: 'movie', sources: [source], item: facts }),
      requestVerdict({
        mediaType: 'movie',
        sources: [{ ...source, people: [] }],
        item: { ...facts, cast: undefined },
      }),
    ])
    console.log(
      `\n${item.title} — they gave it ${interaction.rating ?? 'a dislike'}\n` +
        `  in common: ${source.people.map((person) => `${person.name} (${person.titles.length})`).join(', ')}\n` +
        `  with people:    ${withPeople.verdict} — ${withPeople.reason}\n` +
        `  without people: ${without.verdict} — ${without.reason}`,
    )
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await pool.end()
}
