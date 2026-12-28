import type { MediaType } from '../../../data/mediaItems.ts'
import { leverLabels } from '../../../data/promptComparison/levers.ts'
import { mediaTypeUiFor } from '../../../mediaTypes.ts'

export function comparisonSubject(mediaType: MediaType): string {
  return `Recommended ${mediaTypeUiFor(mediaType).plural}`
}

export function comparisonName(mediaType: MediaType, levers: string): string {
  return `${comparisonSubject(mediaType)}: ${levers.split('|').map(leverLabels).join(' vs ')}`
}
