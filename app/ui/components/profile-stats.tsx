import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { card } from '../shared/card.ts'
import { space } from '../shared/spacing.ts'
import { Link } from '../shared/form-controls.tsx'

const stripStyle = css({
  ...card({ padding: 'tight' }),
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'stretch',
  margin: `0 0 ${space[4]}`,
})

// The log's counts and the follow counts are two groups, a rule between them,
// so on a phone each wraps onto its own line rather than splitting mid-group.
const groupStyle = css({ display: 'flex', flex: '1 1 auto', flexWrap: 'wrap' })
const socialGroupStyle = css({
  borderLeft: '1px solid var(--rule)',
  '@media (max-width: 520px)': { borderLeft: 'none', borderTop: '1px solid var(--rule)' },
})

const statStyle = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  flex: '1 1 0',
  minWidth: '72px',
  padding: `${space[2]} ${space[1]}`,
  borderRadius: '6px',
})
const statLinkStyle = css({ '&:hover': { background: 'var(--paper-tint)' } })
const numberStyle = css({ fontSize: '20px', fontWeight: 600, lineHeight: 1.2, color: 'var(--ink)' })
const labelStyle = css({ fontSize: '12px', color: 'var(--muted)' })

function Stat(handle: Handle<{ count: number; label: string; href: string | null }>) {
  return () => {
    const { count, label, href } = handle.props
    const body = (
      <>
        <span mix={numberStyle}>{count.toLocaleString('en-GB')}</span>
        <span mix={labelStyle}>{label}</span>
      </>
    )
    return href ? (
      <Link href={href} variant="wrap" mix={[statStyle, statLinkStyle]}>
        {body}
      </Link>
    ) : (
      <span mix={statStyle}>{body}</span>
    )
  }
}

export type LoggedCounts = Partial<Record<ActiveMediaType, number>>

export interface ProfileStatsProps {
  // What's been logged of each type (countUserMediaLogByType, or the totals
  // in MediaSummaries), or null when the viewer may not see the log: the
  // counts would say what it holds.
  logged: LoggedCounts | null
  // The viewer's tab order, so the counts read in the order the tabs below do.
  order: readonly ActiveMediaType[]
  // Where a type's count leads: that type's whole log.
  logHref: (type: ActiveMediaType) => string
  followersCount: number
  followingCount: number
  // Null when the lists are private to this viewer.
  followersHref: string | null
  followingHref: string | null
}

// The row of counts at the top of a profile, yours or someone else's.
export function ProfileStats(handle: Handle<ProfileStatsProps>) {
  return () => {
    const { logged, order, logHref, followersCount, followingCount, followersHref, followingHref } =
      handle.props

    return (
      <div mix={stripStyle}>
        {logged && (
          <div mix={groupStyle}>
            {order.map((type) => {
              const ui = MEDIA_TYPE_UI[type]
              const count = logged[type] ?? 0
              return (
                <Stat
                  count={count}
                  label={count === 1 ? ui.singular : ui.plural}
                  href={count > 0 ? logHref(type) : null}
                />
              )
            })}
          </div>
        )}
        <div mix={logged ? [groupStyle, socialGroupStyle] : groupStyle}>
          <Stat
            count={followersCount}
            label={followersCount === 1 ? 'follower' : 'followers'}
            href={followersHref}
          />
          <Stat count={followingCount} label="following" href={followingHref} />
        </div>
      </div>
    )
  }
}
