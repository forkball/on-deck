// How far a log has moved since a taste profile was written from it. Free of the
// database and the model, so the rule is tested directly.
import { createHash } from 'node:crypto'

import { trajectoryField } from '../consumptions.ts'
import type { ProfileLogEntry } from './tasteProfile.ts'

interface Settings {
  logLimit: number | null
  useNotes: boolean
}

// Per media item, a short hash of what the prompt says about it, then one of its
// note where there is one. Apart, because a changed note is treated differently.
export type LogFingerprints = Record<string, string>

const MOST_CHANGES = 10
const SHARE_OF_LOG = 0.05

function short(text: string): string {
  return createHash('sha1').update(text).digest('hex').slice(0, 10)
}

export function fingerprintLog(log: ProfileLogEntry[], settings: Settings): LogFingerprints {
  const scoped = settings.logLimit == null ? log : log.slice(0, settings.logLimit)
  return Object.fromEntries(
    scoped.map((entry) => {
      const { interaction, item } = entry
      const said = [
        item?.title ?? '',
        interaction.status,
        interaction.rating ?? '',
        interaction.disliked ?? '',
        ...trajectoryField(entry),
      ]
      const note = settings.useNotes && interaction.notes ? `.${short(interaction.notes)}` : ''
      return [String(item?.id ?? 0), short(said.join('\u0001')) + note]
    }),
  )
}

// One more film in hundreds doesn't change someone's taste, and rewriting reads
// all of them. What someone takes back is different: a removed title, or a note
// changed or deleted, must not go on being described.
export function hasMovedOn(before: LogFingerprints, log: ProfileLogEntry[], settings: Settings): boolean {
  const logged = new Set(log.map(({ item }) => String(item?.id ?? 0)))
  if (Object.keys(before).some((id) => !logged.has(id))) return true

  const now = Object.entries(fingerprintLog(log, settings))
  let changes = 0
  for (const [id, fingerprint] of now) {
    const was = before[id]
    if (was === fingerprint) continue
    const note = was?.split('.')[1]
    if (note && note !== fingerprint.split('.')[1]) return true
    changes++
  }
  return changes >= Math.max(1, Math.min(MOST_CHANGES, Math.floor(now.length * SHARE_OF_LOG)))
}
