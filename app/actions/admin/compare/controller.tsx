import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import { countUserMediaLog } from '../../../data/mediaItems.ts'
import {
  answerComparison,
  answersOf,
  getComparison,
  listComparisons,
  MAX_RUNNING,
  resultOf,
  scoresOf,
  startComparison,
} from '../../../data/promptComparison/comparisons.ts'
import { MAX_SETUPS, parseSetups, serializeSetups } from '../../../data/promptComparison/levers.ts'
import { BETTER_CHOICES, sideAt, type ComparisonAnswers } from '../../../data/promptComparison/outcome.ts'
import { MEDIA_TYPES } from '../../../data/schema.ts'
import { displayLabel } from '../../../data/users.ts'
import { mediaTypeUiFor, parseMediaOrder } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { notFound, parseIdParam } from '../../route-params.ts'
import { outcomeFrom, redirectWithOutcome } from '../outcome.tsx'
import { adminMiddleware } from '../require-admin.ts'
import { ComparisonIndexPage } from './index-page.tsx'
import { ComparisonPage } from './show-page.tsx'

const startSchema = f.object({
  kind: f.fields(s.array(s.enum_(['verdict', 'picks']))),
  mediaType: f.fields(s.array(s.enum_(MEDIA_TYPES))),
})
const choiceSchema = s.enum_(BETTER_CHOICES)

// Every comparison here is the signed-in admin's own: another member's log is
// not theirs to run this on.
export default createController(routes.admin.compare, {
  middleware: [...adminMiddleware],
  actions: {
    async index(context) {
      const identity = context.get(Auth).identity
      const comparisons = await listComparisons(context.get(Database), identity.id)
      return context.render(
        <ComparisonIndexPage
          comparisons={comparisons}
          scores={scoresOf(comparisons)}
          order={parseMediaOrder(identity.media_order)}
          outcome={outcomeFrom(context.url)}
          displayName={displayLabel(identity)}
        />,
      )
    },

    async start(context) {
      const form = context.get(FormData)
      const parsed = s.parseSafe(startSchema, form)
      if (!parsed.success) return new Response('Invalid request', { status: 400 })
      // One comparison for each test on each log.
      const { kind: kinds, mediaType: mediaTypes } = parsed.value
      const choices = mediaTypes.flatMap((mediaType) => kinds.map((kind) => ({ kind, mediaType })))
      const chosen = serializeSetups(
        Array.from({ length: MAX_SETUPS }, (_, index) => form.getAll(`setup-${index}`).map(String)),
      )
      const db = context.get(Database)
      const identity = context.get(Auth).identity
      const index = routes.admin.compare.index.href()
      const refuse = (error: string) => redirectWithOutcome(index, { error })
      if (choices.length === 0) return refuse('Tick at least one test and one log.')
      if (chosen === '') return refuse('Tick at least one thing to change.')
      if (choices.length > MAX_RUNNING) {
        return refuse(`That is ${choices.length} comparisons, and ${MAX_RUNNING} can run at once.`)
      }
      for (const mediaType of mediaTypes) {
        if ((await countUserMediaLog(db, identity.id, { type: mediaType })) === 0) {
          return refuse(`You haven't logged any ${mediaTypeUiFor(mediaType).plural} yet.`)
        }
      }

      const setups = parseSetups(chosen)
      const started: number[] = []
      for (const choice of choices) {
        const id = await startComparison(db, identity, { ...choice, setups })
        if (id !== null) started.push(id)
      }
      if (started.length < choices.length) {
        return refuse(
          `Started ${started.length} of ${choices.length}. The rest are already running, or would make ` +
            `more than ${MAX_RUNNING} at once.`,
        )
      }
      if (started.length === 1) {
        return redirect(routes.admin.compare.show.href({ comparisonId: String(started[0]) }), 303)
      }
      return redirectWithOutcome(index, { notice: `Started ${started.length} comparisons.` })
    },

    async show(context) {
      const id = parseIdParam(context.params.comparisonId)
      if (id === null) return notFound()
      const identity = context.get(Auth).identity
      const comparison = await getComparison(context.get(Database), id, identity.id)
      if (!comparison) return notFound()

      return context.render(
        <ComparisonPage
          comparison={comparison}
          result={resultOf(comparison)}
          answers={answersOf(comparison)}
          outcome={outcomeFrom(context.url)}
          displayName={displayLabel(identity)}
        />,
      )
    },

    async answer(context) {
      const id = parseIdParam(context.params.comparisonId)
      if (id === null) return notFound()
      const identity = context.get(Auth).identity
      const comparison = await getComparison(context.get(Database), id, identity.id)
      const result = comparison && resultOf(comparison)
      if (result?.kind !== 'picks') return notFound()

      const form = context.get(FormData)
      const better: ComparisonAnswers['better'] = []
      for (const [index, round] of result.rounds.entries()) {
        const choice = s.parseSafe(choiceSchema, form.get(`better-${index}`))
        if (choice.success && (choice.value === 'same' || sideAt(round, choice.value) != null)) {
          better.push(choice.value)
        }
      }
      const show = routes.admin.compare.show.href({ comparisonId: String(id) })
      if (better.length < result.rounds.length) {
        return redirectWithOutcome(show, { error: 'Choose an answer for every round.' })
      }

      const wanted = form.getAll('wanted').filter((value) => typeof value === 'string')
      // Kept only the first time, which the page it lands on shows.
      await answerComparison(id, identity.id, { better, wanted })
      return redirect(show, 303)
    },
  },
})
