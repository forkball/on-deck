import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'

import { parseFeatureFlagKey, type FeatureFlagKey } from '../../../data/featureFlags/catalog.ts'
import {
  assignFlag,
  deleteFlagState,
  EMPTY_FLAG_SUMMARY,
  loadFlagAssignments,
  loadFlagSummaries,
  setRolloutPercent,
  unassignFlag,
} from '../../../data/featureFlags/flags.ts'
import { parseRolloutPercent } from '../../../data/featureFlags/rollout.ts'
import type { User } from '../../../data/schema.ts'
import { displayLabel, findUserByIdentifier } from '../../../data/users.ts'
import { requireAuth } from '../../../middleware/auth.ts'
import { routes } from '../../../routes.ts'
import { notFound, parseIdParam } from '../../route-params.ts'
import { memberFieldSchema, noSuchMember } from '../member-field.tsx'
import { outcomeFrom, redirectWithOutcome, type AdminOutcome } from '../outcome.tsx'
import { requireAdmin } from '../require-admin.ts'
import { AdminFlagsPage } from './index-page.tsx'
import { AdminFlagPage } from './show-page.tsx'

const rolloutSchema = f.object({ percent: f.field(s.defaulted(s.string(), '')) })

const assignSchema = f.object({
  identifier: memberFieldSchema,
  enabled: f.field(s.defaulted(s.string(), '')),
})

// Back to the flag's page, with what the post came to for its toast.
function back(flagKey: FeatureFlagKey, outcome: AdminOutcome): Response {
  return redirectWithOutcome(routes.admin.flags.show.href({ flagKey }), outcome)
}

export default createController(routes.admin.flags, {
  middleware: [requireAuth<User>(), requireAdmin],
  actions: {
    async index(context) {
      return context.render(
        <AdminFlagsPage
          summaries={await loadFlagSummaries(context.get(Database))}
          outcome={outcomeFrom(context.url)}
          displayName={displayLabel(context.get(Auth).identity)}
        />,
      )
    },

    async show(context) {
      const flagKey = parseFeatureFlagKey(context.params.flagKey)
      if (!flagKey) return notFound()

      const db = context.get(Database)
      const [summaries, assignments] = await Promise.all([
        loadFlagSummaries(db),
        loadFlagAssignments(db, flagKey),
      ])

      return context.render(
        <AdminFlagPage
          flagKey={flagKey}
          summary={summaries.get(flagKey) ?? EMPTY_FLAG_SUMMARY}
          assignments={assignments}
          outcome={outcomeFrom(context.url)}
          displayName={displayLabel(context.get(Auth).identity)}
        />,
      )
    },

    async rollout(context) {
      const flagKey = parseFeatureFlagKey(context.params.flagKey)
      if (!flagKey) return notFound()

      const parsed = s.parseSafe(rolloutSchema, context.get(FormData))
      if (!parsed.success) return new Response('Invalid request', { status: 400 })

      const percent = parseRolloutPercent(parsed.value.percent)
      if (percent === null) return back(flagKey, { error: 'The rollout is a whole number from 0 to 100.' })

      await setRolloutPercent(context.get(Database), flagKey, percent)
      return back(flagKey, { notice: `Rolled out to ${percent}% of members.` })
    },

    async assign(context) {
      const flagKey = parseFeatureFlagKey(context.params.flagKey)
      if (!flagKey) return notFound()

      const parsed = s.parseSafe(assignSchema, context.get(FormData))
      if (!parsed.success) return new Response('Invalid request', { status: 400 })

      const { identifier, enabled } = parsed.value
      if (enabled !== 'on' && enabled !== 'off') return new Response('Invalid request', { status: 400 })

      const db = context.get(Database)
      const user = await findUserByIdentifier(db, identifier)
      if (!user) return back(flagKey, { error: noSuchMember(identifier) })

      await assignFlag(db, flagKey, user.id, enabled === 'on')
      return back(flagKey, { notice: `Switched ${enabled} for ${displayLabel(user)}.` })
    },

    async unassign(context) {
      const flagKey = parseFeatureFlagKey(context.params.flagKey)
      const userId = parseIdParam(context.params.userId)
      if (!flagKey || userId === null) return notFound()

      await unassignFlag(context.get(Database), flagKey, userId)
      return back(flagKey, { notice: 'Back to the rollout.' })
    },

    // The cleanup. Any text is taken as the key, since a retired one is by
    // definition not in the catalog to be parsed against; a key that is still
    // defined is refused, since clearing it would reset a live flag to 0%.
    async purge(context) {
      const key = context.params.flagKey
      const index = routes.admin.flags.index.href()
      if (parseFeatureFlagKey(key) !== null) {
        return redirectWithOutcome(index, {
          error: `${key} is still defined in code — remove it from the catalog first.`,
        })
      }

      await deleteFlagState(context.get(Database), key)
      return redirectWithOutcome(index, { notice: `Cleared ${key}.` })
    },
  },
})
