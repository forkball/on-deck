import { mediaTypeUiFor } from '../../mediaTypes.ts'
import type { MediaType, UserLogEntry } from '../mediaItems.ts'
import {
  explainTrajectories,
  profilePromptRows,
  type TasteProfileSettings,
} from '../recommendations/tasteProfile.ts'
import { describeSource, type VerdictSource, type verdictItemFacts } from '../tasteVerdicts/prompt.ts'

// Database-free: what the model is asked about a list, and reading its answer.

export interface RankingMember {
  userId: number
  label: string
  sources: VerdictSource[]
  // What they have already logged about titles on the list.
  said: { mediaItemId: number; entry: ReturnType<typeof profilePromptRows>[number] }[]
}

export interface RankingItem {
  mediaItemId: number
  mediaType: MediaType
  facts: ReturnType<typeof verdictItemFacts>
}

// Read through the member's own settings, like everything else sent about them:
// an entry past their log limit, or a note they don't share, is left out.
export function saidAboutList(
  log: UserLogEntry[],
  settings: TasteProfileSettings,
  itemIds: ReadonlySet<number>,
): RankingMember['said'] {
  return profilePromptRows(log, settings).flatMap((entry, index) => {
    const id = log[index].item?.id
    return id != null && itemIds.has(id) ? [{ mediaItemId: id, entry }] : []
  })
}

const integer = { type: 'integer' as const }

export const RANKING_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  properties: {
    titles: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        additionalProperties: false,
        properties: {
          title_number: integer,
          scores: {
            type: 'array' as const,
            items: {
              type: 'object' as const,
              additionalProperties: false,
              properties: { person_number: integer, score: integer },
              required: ['person_number', 'score'],
            },
          },
          reason: { type: 'string' as const },
        },
        required: ['title_number', 'scores', 'reason'],
      },
    },
  },
  required: ['titles'],
}

// People and titles go by number, counting from 1, so the answer can't miss one
// over how a name is spelled.
function describeMember(member: RankingMember, index: number, items: RankingItem[]): string {
  const numbers = new Map(items.map((item, i) => [item.mediaItemId, i + 1]))
  const said = member.said.map(({ mediaItemId, entry }) => ({
    title_number: numbers.get(mediaItemId),
    ...entry,
  }))
  return (
    `# Person ${index + 1}: ${member.label}\n\n` +
    member.sources.map(describeSource).join('\n\n') +
    (said.length > 0
      ? `\n\n## What they have already logged about titles on the list\n${JSON.stringify(said, null, 2)}` +
        explainTrajectories(
          member.said.map(({ entry }) => entry),
          '\n\n',
        )
      : '')
  )
}

export function buildRankingPrompt(members: RankingMember[], items: RankingItem[]): string {
  const alone = members.length === 1
  const list = items.map((item, index) => ({
    title_number: index + 1,
    medium: mediaTypeUiFor(item.mediaType).singular,
    ...item.facts,
  }))
  return (
    `${alone ? 'Someone is' : `A group of ${members.length} people are`} choosing between ` +
    `${items.length} titles${alone ? '' : ' to share'}. Here is what ${alone ? 'their log says' : 'each of their logs says'} about their taste.\n\n` +
    `${members.map((member, index) => describeMember(member, index, items)).join('\n\n')}\n\n` +
    `# The list\n${JSON.stringify(list, null, 2)}\n\n` +
    `For every title on the list, score how much ${alone ? 'they' : 'each person'} would enjoy it, from 0 to 100: ` +
    `80 and up for a strong match, 60 to 79 for a probable one, 40 to 59 when it pulls both ways or there is ` +
    `too little to go on, under 40 when it runs against their taste. Use what's above and what you know of ` +
    `each title, and spread the scores out: these are being chosen between, so two titles should only score ` +
    `the same when nothing separates them. ` +
    `Where a taste above is in a different medium from a title, read across from it (themes, tone, pace, style). ` +
    `Take what someone has logged about a title itself as the best evidence there is: a rating says how much ` +
    `they enjoyed it, and "not_interested" means they have turned it down. ` +
    (alone
      ? `Then give a reason for each in one or two sentences, speaking to them as "you"`
      : `Score each person on their own taste, not on the group's: the scores are combined afterwards. ` +
        `Then give a reason for each in one or two sentences, saying who it suits and who it might not, by name`) +
    `, and naming the specific things in their taste it meets or misses. Mention it when someone has already ` +
    `finished the title. Don't mention scores or numbers, don't recap the plot, and don't invent facts.`
  )
}

export interface RankedAnswer {
  mediaItemId: number
  memberScores: Record<string, number>
  reason: string
}

interface RawAnswer {
  titles: { title_number: number; scores: { person_number: number; score: number }[]; reason: string }[]
}

// Null when a title or a person was left out: an order missing one of either
// isn't an order of the list that was asked about.
export function readRankingAnswer(
  answer: RawAnswer,
  members: RankingMember[],
  items: RankingItem[],
): RankedAnswer[] | null {
  const byNumber = new Map(answer.titles.map((title) => [title.title_number, title]))
  const read: RankedAnswer[] = []
  for (const [i, item] of items.entries()) {
    const title = byNumber.get(i + 1)
    if (!title?.reason.trim()) return null
    const scores = new Map(title.scores.map((entry) => [entry.person_number, entry.score]))
    const memberScores: Record<string, number> = {}
    for (const [m, member] of members.entries()) {
      const score = scores.get(m + 1)
      if (score == null) return null
      memberScores[member.userId] = Math.min(100, Math.max(0, score))
    }
    read.push({ mediaItemId: item.mediaItemId, memberScores, reason: title.reason.trim() })
  }
  return read
}
