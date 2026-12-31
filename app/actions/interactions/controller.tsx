import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import {
  forgetConsumption,
  logAgain,
  updateConsumption,
  type ConsumptionKey,
} from '../../data/consumptions.ts'
import { deleteInteraction, updateInteraction } from '../../data/mediaItems.ts'
import { sameDay } from '../../data/imports/classify.ts'
import { checkTitleUnlocksQuietly } from '../../data/profileTitles/unlocks.ts'
import { parseLogForm, parseTimeForm } from '../log-form.ts'
import { notFound, parseIdParam } from '../route-params.ts'
import { requireAuth } from '../../middleware/auth.ts'
import type { User } from '../../data/schema.ts'
import { routes } from '../../routes.ts'
import { formReturnPath } from '../../ui/back-link.ts'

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
      const log = parseLogForm(formData)
      if (!log) return new Response('Invalid input', { status: 400 })

      const db = context.get(Database)
      const updated = await updateInteraction(db, interactionId, auth.identity.id, {
        status: log.status,
        ...log.opinion,
        consumedAt: log.at ?? undefined,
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
      const time = parseTimeForm(formData)
      if (!time) return new Response('Invalid input', { status: 400 })

      const userId = context.get(Auth).identity.id
      const db = context.get(Database)
      // Today's date, as the form starts, means now rather than midnight.
      const at = time.at == null || sameDay(time.at, Date.now()) ? Date.now() : time.at
      if (!(await logAgain(interactionId, userId, time.opinion, at))) return notFound()
      await checkTitleUnlocksQuietly(db, userId)

      return redirect(formReturnPath(formData) ?? savedProfileHref(), 303)
    },

    async updateTime(context) {
      const interactionId = parseIdParam(context.params.interactionId)
      const key = parseTimeKey(context.params.timeId)
      if (interactionId == null || key == null) return notFound()

      const formData = context.get(FormData)
      const time = parseTimeForm(formData)
      if (!time) return new Response('Invalid input', { status: 400 })

      const userId = context.get(Auth).identity.id
      if (!(await updateConsumption(interactionId, userId, key, time.opinion, time.at))) return notFound()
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
