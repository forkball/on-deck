import type { Db } from '../../../data/db.ts'
import { stripPublisherPromo } from '../../../data/catalog/blurb.ts'
import { largePosterUrl } from '../../../data/catalog/posterUrls.ts'
import { getMediaItemDetail } from '../../../data/mediaItems.ts'
import { parseMediaMetadata } from '../../../data/mediaMetadata.ts'
import type { MediaItem } from '../../../data/schema.ts'
import { MEDIA_TYPE_UI, mediaTypeUiFor } from '../../../mediaTypes.ts'
import type { LinkPreview } from '../../../ui/components/link-preview.tsx'
import { summarize } from '../../../ui/components/summarize.ts'
import { capitalize } from '../../../ui/shared/capitalize.ts'
import { joinWithAnd } from '../../../ui/shared/join-with-and.ts'
import { parseIdParam } from '../../route-params.ts'

// The preview for a shared link to a title. A crawler is signed out, so the
// login page is where it ends up and the only page that can describe the link.
//
// Titles only: what is in the catalog is public, while a profile or a
// recommendation run is a member's own, and naming it here would show it to
// anyone who tried its address.
export async function loadSharedTitlePreview(db: Db, path: string | null): Promise<LinkPreview | null> {
  const id = sharedTitleId(path)
  const item = id == null ? null : await getMediaItemDetail(db, id)
  return item && titlePreview(item)
}

// The media item a return path (one safeReturnPath let through) is the detail
// page of.
export function sharedTitleId(path: string | null): number | null {
  const pathname = path?.split(/[?#]/)[0]
  const id = parseIdParam(pathname?.split('/').at(-1))
  if (id == null) return null
  return Object.values(MEDIA_TYPE_UI).some((ui) => ui.hrefs.show(id) === pathname) ? id : null
}

export function titlePreview(item: Pick<MediaItem, 'type' | 'title' | 'metadata'>): LinkPreview {
  const { releaseYear, creator, creators, overview, posterUrl } = parseMediaMetadata(item.metadata)
  const by = creators.length > 1 ? joinWithAnd(creators) : creator
  const kind = capitalize(mediaTypeUiFor(item.type).singular)
  const blurb = overview && summarize(item.type === 'book' ? stripPublisherPromo(overview) : overview)

  return {
    title: releaseYear ? `${item.title} (${releaseYear})` : item.title,
    description: [by ? `${kind} by ${by}` : kind, blurb].filter(Boolean).join(' · '),
    posterUrl: posterUrl && largePosterUrl(posterUrl),
  }
}
