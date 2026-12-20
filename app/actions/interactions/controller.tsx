import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import {
  forgetConsumption,
  logAgain,
  updateConsumption,
  type ConsumptionKey,
  type TimeOpinion,
} from '../../data/consumptions.ts'
import { deleteInteraction, parseRatingSubmission, updateInteraction } from '../../data/mediaItems.ts'
import { checkTitleUnlocksQuietly } from '../../data/profileTitles/unlocks.ts'
import { notFound, parseIdParam } from '../route-params.ts'
import { requireAuth } from '../../middleware/auth.ts'
import { INTERACTION_STATUSES, type User } from '../../data/schema.ts'
import { routes } from '../../routes.ts'
import { formReturnPath } from '../../ui/back-link.ts'

const updateSchema = f.object({
  status: f.field(s.enum_(INTERACTION_STATUSES)),
  rating: f.field(s.defaulted(s.string(), '')),
  notes: f.field(s.defaulted(s.string(), '')),
})

// A time through's rating and note, as the log-again and edit-time forms send
// them. Null for a form that doesn't parse.
const opinionSchema = f.object({
  rating: f.field(s.defaulted(s.string(), '')),
  notes: f.field(s.defaulted(s.string(), '')),
})

function parseOpinion(formData: FormData): TimeOpinion | null {
  const parsed = s.parseSafe(opinionSchema, formData)
  if (!parsed.success) return null
  return { ...parseRatingSubmission(parsed.value.rating), notes: parsed.value.notes || null }
}

// The time a `:timeId` names — see routes.interactions.
function parseTimeKey(timeId: string | undefined): ConsumptionKey | null {
  return timeId === 'latest' ? timeId : parseIdParam(timeId)
}

function savedProfileHref(): string {
  return routes.profile.index.href(null, { searchParams: { saved: 1 } })
}

export default createController(routes.interactions, {
  middleware: [requireAuth<User>()],
  actions: {
    async update(context) {
      const auth = context.get(Auth)

      const interactionId = parseIdParam(context.params.interactionId)
      if (interactionId == null) return notFound()

      const formData = context.get(FormData)
      const parsed = s.parseSafe(updateSchema, formData)

      if (!parsed.success) {
        return new Response('Invalid input', { status: 400 })
      }

      // One field, two columns — see parseRatingSubmission.
      const { rating, disliked } = parseRatingSubmission(parsed.value.rating)

      const db = context.get(Database)
      const updated = await updateInteraction(db, interactionId, auth.identity.id, {
        status: parsed.value.status,
        rating,
        disliked,
        notes: parsed.value.notes || null,
      })

      if (!updated) {
        return new Response('Not Found', { status: 404 })
      }
      await checkTitleUnlocksQuietly(db, auth.identity.id)

      return redirect(formReturnPath(formData) ?? savedProfileHref(), 303)
    },

    async again(context) {
      const interactionId = parseIdParam(context.params.interactionId)
      if (interactionId == null) return notFound()

      const formData = context.get(FormData)
      const opinion = parseOpinion(formData)
      if (!opinion) return new Response('Invalid input', { status: 400 })

      const userId = context.get(Auth).identity.id
      const db = context.get(Database)
      if (!(await logAgain(interactionId, userId, opinion))) return notFound()
      await checkTitleUnlocksQuietly(db, userId)

      return redirect(formReturnPath(formData) ?? savedProfileHref(), 303)
    },

    async updateTime(context) {
      const interactionId = parseIdParam(context.params.interactionId)
      const key = parseTimeKey(context.params.timeId)
      if (interactionId == null || key == null) return notFound()

      const formData = context.get(FormData)
      const opinion = parseOpinion(formData)
      if (!opinion) return new Response('Invalid input', { status: 400 })

      const userId = context.get(Auth).identity.id
      if (!(await updateConsumption(interactionId, userId, key, opinion))) return notFound()
      await checkTitleUnlocksQuietly(context.get(Database), userId)

      return redirect(formReturnPath(formData) ?? savedProfileHref(), 303)
    },

    async forgetTime(context) {
      const interactionId = parseIdParam(context.params.interactionId)
      const key = parseTimeKey(context.params.timeId)
      if (interactionId == null || key == null) return notFound()

      if (!(await forgetConsumption(interactionId, context.get(Auth).identity.id, key))) return notFound()

      return redirect(formReturnPath(context.get(FormData)) ?? savedProfileHref(), 303)
    },

    async destroy(context) {
      const auth = context.get(Auth)

      const interactionId = parseIdParam(context.params.interactionId)
      if (interactionId == null) return notFound()

      const formData = context.get(FormData)
      const returnTo = formReturnPath(formData)

      const db = context.get(Database)
      const deleted = await deleteInteraction(db, interactionId, auth.identity.id)

      if (!deleted) {
        return new Response('Not Found', { status: 404 })
      }

      return redirect(returnTo ?? savedProfileHref(), 303)
    },
  },
})
