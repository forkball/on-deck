import type { MediaType } from '../../../data/mediaItems.ts'
import { leverLabels } from '../../../data/promptComparison/levers.ts'
import { mediaTypeUiFor } from '../../../mediaTypes.ts'

export function comparisonSubject(comparison: { kind: string; media_type: MediaType }): string {
  const noun = mediaTypeUiFor(comparison.media_type).plural
  const what = comparison.kind === 'verdict' ? '“Would you like it?”' : 'Recommended'
  return `${what} ${noun}`
}

export function comparisonName(comparison: { kind: string; levers: string; media_type: MediaType }): string {
  return `${comparisonSubject(comparison)}: ${comparison.levers.split('|').map(leverLabels).join(' vs ')}`
}
