import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'

import type { TimeOpinion } from '../data/consumptions.ts'
import { parseRatingSubmission, type InteractionStatus } from '../data/mediaItems.ts'
import { INTERACTION_STATUSES } from '../data/schema.ts'
import { parseDayInput } from '../ui/components/dates.ts'

// What the log forms send: MediaLogForm for a whole log, and the rewatch and
// earlier-time forms for one time through, which have no status.
const timeFields = {
  rating: f.field(s.defaulted(s.string(), '')),
  notes: f.field(s.defaulted(s.string(), '')),
  date: f.field(s.defaulted(s.string(), '')),
}
const timeSchema = f.object(timeFields)
const logSchema = f.object({ status: f.field(s.enum_(INTERACTION_STATUSES)), ...timeFields })

export interface TimeForm {
  opinion: TimeOpinion
  // The day picked, as its UTC midnight; null when the field was left empty.
  at: number | null
}

// Null for a form that doesn't parse, or a day that isn't one.
export function parseTimeForm(formData: FormData): TimeForm | null {
  const parsed = s.parseSafe(timeSchema, formData)
  return parsed.success ? toTimeForm(parsed.value) : null
}

export function parseLogForm(formData: FormData): (TimeForm & { status: InteractionStatus }) | null {
  const parsed = s.parseSafe(logSchema, formData)
  if (!parsed.success) return null
  const time = toTimeForm(parsed.value)
  if (!time) return null
  // The date box only shows for a finished status, but the browser still sends
  // whatever it holds. Kept for any other status, a day picked and then left
  // behind would backdate the log's activity and sort it too low in the list.
  const at = parsed.value.status === 'consumed' ? time.at : null
  return { ...time, at, status: parsed.value.status }
}

function toTimeForm(value: { rating: string; notes: string; date: string }): TimeForm | null {
  const at = parseDayInput(value.date)
  if (Number.isNaN(at)) return null
  // One field, two columns — see parseRatingSubmission.
  return { opinion: { ...parseRatingSubmission(value.rating), notes: value.notes || null }, at }
}
