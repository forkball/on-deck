import type { UserLogEntry } from '../mediaItems.ts'
import type { SeenBy } from '../../ui/shared/seen-by.ts'
import type { ExcludedTitles } from './picks.ts'

// Type-only imports, deliberately: this module holds the rule for what a run may
// not suggest, and nothing else. Keeping it free of the database and of the
// model client is what lets the rule be tested directly — the same reason
// imports/classify.ts and imports/review.ts are shaped this way.

export interface Exclusions {
  // A prompt hint the model is free to ignore. What was seen is highest rated first,
  // so a prompt that trims it keeps what it is likeliest to suggest again.
  titles: ExcludedTitles
  // The hard filter. generate.ts drops any candidate whose catalog id is in here.
  externalIds: Set<string>
}

export interface ExclusionOptions {
  // An "I'm feeling lucky" run gets one pick and no filters, so the bar is
  // higher: anything anyone in the group has logged at all — meant to, part-way
  // through, finished, or turned down — is out. An ordinary run hands back eight
  // and only excludes what most of the group has actually finished, so one
  // person's want-to-watch showing up is a feature there and a bug here.
  lucky?: boolean
  // What the person asked for on an ordinary group run: exclude what anyone has
  // finished, what most have (the default), or nothing they've finished at all.
  // Only the finished rule moves — a rejection is out whichever is chosen, and a
  // lucky run ignores this for its own stricter bar.
  seenBy?: SeenBy
}

// How many members have to have finished something before it is out. Infinity
// for 'any': nobody's having seen it counts against it.
function seenThresholdFor(memberCount: number, options: ExclusionOptions): number {
  if (options.lucky === true) return 1
  switch (options.seenBy) {
    case 'no_one':
      return 1
    case 'any':
      return Infinity
    default:
      // More than half, so at least half the group hasn't seen what's left.
      return Math.floor(memberCount / 2) + 1
  }
}

// One entry per member, each their whole log for the type being generated.
//
// Two rules, and only the id set enforces either: seen excludes once enough of
// the group has — see seenThresholdFor — and a rejection excludes on its own,
// from anyone.
export function buildExclusions(memberLogs: UserLogEntry[][], options: ExclusionOptions = {}): Exclusions {
  const lucky = options.lucky === true
  const seenThreshold = seenThresholdFor(memberLogs.length, options)

  const titles: ExcludedTitles = { seen: [], rejected: [] }
  const externalIds = new Set<string>()

  // Keyed by catalog id: two people's rows for the same film are different rows.
  // Title is the fallback, and the only key for anything unmatched.
  const seenBy = new Map<string, { count: number; rating: number; title?: string; externalId?: string }>()

  // Same key as the tally, or a title several people turned down is named once
  // per person in the prompt.
  const rejectedKeys = new Set<string>()

  for (const log of memberLogs) {
    // Per member, so one person's duplicate rows can't cross the threshold alone.
    const countedThisMember = new Set<string>()

    for (const { interaction, item } of log) {
      const key = item?.external_id ?? item?.title
      if (!key) continue

      if (interaction.status === 'not_interested') {
        if (item?.external_id) externalIds.add(item.external_id)
        if (item?.title && !rejectedKeys.has(key)) {
          rejectedKeys.add(key)
          titles.rejected.push(item.title)
        }
        continue
      }
      // A lucky run counts every remaining status, so a title already sitting on
      // someone's want-to list isn't handed back to them as a discovery. The
      // prompt calls the whole list "seen", which is a shade off for those rows
      // — it is an exclusion list, not a claim about what they've watched.
      if (!lucky && interaction.status !== 'consumed') continue

      if (countedThisMember.has(key)) continue
      countedThisMember.add(key)

      const tally = seenBy.get(key) ?? { count: 0, rating: 0 }
      tally.count += 1
      tally.rating = Math.max(tally.rating, interaction.rating ?? 0)
      tally.title ??= item?.title ?? undefined
      tally.externalId ??= item?.external_id ?? undefined
      seenBy.set(key, tally)
    }
  }

  for (const { count, title, externalId } of [...seenBy.values()].sort((a, b) => b.rating - a.rating)) {
    if (count < seenThreshold) continue
    if (title) titles.seen.push(title)
    if (externalId) externalIds.add(externalId)
  }

  return { titles, externalIds }
}
