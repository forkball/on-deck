import type { Handle } from 'remix/component'

import type { listUserMediaLog } from '../../data/mediaItems.ts'
import type { User } from '../../data/schema.ts'
import { displayLabel } from '../../data/users.ts'
import { routes } from '../../routes.ts'
import { Page } from '../../ui/components/page.tsx'
import { Pagination } from '../../ui/components/pagination.tsx'
import { WatchedList } from '../../ui/components/watched-list.tsx'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'

export interface UserWatchedPageProps {
  user: User
  movieLog: Awaited<ReturnType<typeof listUserMediaLog>>
  mediaType: ActiveMediaType
  page: number
  totalPages: number
  displayName: string
}

export function UserWatchedPage(handle: Handle<UserWatchedPageProps>) {
  return () => {
    const { user, movieLog, mediaType, page, totalPages, displayName } = handle.props
    const label = displayLabel(user)
    const ui = MEDIA_TYPE_UI[mediaType]
    // The type is always named: a URL without one opens on the viewer's first tab.
    const pageHref = (p: number) =>
      routes.users.watched.href({ userId: user.id }, { searchParams: { page: p, type: mediaType } })
    const returnTo = pageHref(page)
    const noun = ui.tabLabel
    // See the profile copy of this page — the verb is per medium.
    const heading = `What ${label} has ${ui.pastParticiple} (${noun})`

    return (
      <Page heading={heading} displayName={displayName}>
        {/* No actions: this is someone else's log, not yours to edit. */}
        <WatchedList log={movieLog} mediaType={mediaType} returnTo={returnTo} />

        {totalPages > 1 && <Pagination page={page} totalPages={totalPages} pageHref={pageHref} />}
      </Page>
    )
  }
}
