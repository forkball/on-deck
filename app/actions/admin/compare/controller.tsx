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
  BETTER_CHOICES,
  getComparison,
  listComparisons,
  loadResult,
  startComparison,
} from '../../../data/profileComparison/comparisons.ts'
import { ROUNDS } from '../../../data/profileComparison/compare.ts'
import { MEDIA_TYPES } from '../../../data/schema.ts'
import { displayLabel } from '../../../data/users.ts'
import { mediaTypeUiFor, parseMediaOrder } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { notFound, parseIdParam } from '../../route-params.ts'
import { outcomeFrom, redirectWithOutcome } from '../outcome.tsx'
import { adminMiddleware } from '../require-admin.ts'
import { ComparisonIndexPage } from './page.tsx'
import { ComparisonPage } from './show-page.tsx'

const startSchema = f.object({ mediaType: f.field(s.enum_(MEDIA_TYPES)) })
const choiceSchema = s.enum_(BETTER_CHOICES)

// Every comparison here is the signed-in admin's own: another member's log is
// not theirs to run this on.
export default createController(routes.admin.compare, {
  middleware: [...adminMiddleware],
  actions: {
    async index(context) {
      const identity = context.get(Auth).identity
      return context.render(
        <ComparisonIndexPage
          comparisons={await listComparisons(context.get(Database), identity.id)}
          order={parseMediaOrder(identity.media_order)}
          outcome={outcomeFrom(context.url)}
          displayName={displayLabel(identity)}
        />,
      )
    },

    async start(context) {
      const parsed = s.parseSafe(startSchema, context.get(FormData))
      if (!parsed.success) return new Response('Invalid request', { status: 400 })
      const { mediaType } = parsed.value

      const db = context.get(Database)
      const identity = context.get(Auth).identity
      const index = routes.admin.compare.index.href()
      if ((await countUserMediaLog(db, identity.id, { type: mediaType })) === 0) {
        return redirectWithOutcome(index, {
          error: `You haven't logged any ${mediaTypeUiFor(mediaType).plural} yet.`,
        })
      }

      const started = await startComparison(db, identity, mediaType)
      if (!started) return redirectWithOutcome(index, { error: 'A comparison is already running.' })
      return redirect(routes.admin.compare.show.href({ comparisonId: String(started.id) }), 303)
    },

    async show(context) {
      const id = parseIdParam(context.params.comparisonId)
      if (id === null) return notFound()
      const identity = context.get(Auth).identity
      const db = context.get(Database)
      const comparison = await getComparison(db, id, identity.id)
      if (!comparison) return notFound()

      return context.render(
        <ComparisonPage
          comparison={comparison}
          result={await loadResult(db, comparison)}
          answers={answersOf(comparison)}
          outcome={outcomeFrom(context.url)}
          displayName={displayLabel(identity)}
        />,
      )
    },

    async answer(context) {
      const id = parseIdParam(context.params.comparisonId)
      if (id === null) return notFound()

      const form = context.get(FormData)
      const better = Array.from({ length: ROUNDS }, (_, round) =>
        s.parseSafe(choiceSchema, form.get(`better-${round}`)),
      ).flatMap((choice) => (choice.success ? [choice.value] : []))
      const show = routes.admin.compare.show.href({ comparisonId: String(id) })
      if (better.length < ROUNDS) {
        return redirectWithOutcome(show, { error: 'Choose a better list for every round.' })
      }

      const wanted = form.getAll('wanted').filter((value) => typeof value === 'string')
      // Refused if already answered or not theirs, which the page it lands on shows.
      await answerComparison(id, context.get(Auth).identity.id, { better, wanted })
      return redirect(show, 303)
    },
  },
})
