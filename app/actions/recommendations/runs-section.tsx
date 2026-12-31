import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { RecommendationRunSummary } from '../../data/recommendations/runs.ts'
import type { UnconfirmedRunDetail } from '../../data/recommendations/unconfirmed.ts'
import { mediaTypeUiFor } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { formatDay } from '../../ui/components/dates.ts'
import { RunList } from '../../ui/components/run-list.tsx'
import { Link } from '../../ui/shared/form-controls.tsx'

const sectionCaption = css({ margin: '0 0 16px', fontSize: '13px', color: 'var(--muted)' })

export interface RunsSectionProps {
  title: string
  caption?: string
  runs: RecommendationRunSummary[]
  // The page it is on, for the runs it links to to come back to.
  returnTo: string
}

// Past runs under their heading, for a page to leave out until there are some.
export function RunsSection(handle: Handle<RunsSectionProps>) {
  return () => {
    const { title, caption, runs, returnTo } = handle.props
    return (
      <section mix={css({ marginTop: '40px' })}>
        <h2>{title}</h2>
        {caption && <p mix={sectionCaption}>{caption}</p>}
        <RunList runs={runs} returnTo={returnTo} />
      </section>
    )
  }
}

// Runs the catalog couldn't answer for. Kept quiet on purpose: a list of things nothing could confirm sits below the
// real runs, says how many it holds and what it is, and stays out of the way.
export function UnconfirmedSection(handle: Handle<{ runs: UnconfirmedRunDetail[] }>) {
  return () => (
    <section mix={css({ marginTop: '40px' })}>
      <h2>Unconfirmed</h2>
      <p mix={sectionCaption}>The catalog was down, so these picks weren't checked.</p>
      <ul mix={css({ listStyle: 'none', margin: 0, padding: 0 })}>
        {handle.props.runs.map((run) => (
          <li key={run.id} mix={css({ padding: '8px 0', borderBottom: '1px solid var(--rule-soft)' })}>
            <Link href={routes.recommendations.unconfirmed.href({ unconfirmedId: String(run.id) })}>
              {run.isLucky ? 'Lucky pick' : `${run.picks.length} ${mediaTypeUiFor(run.mediaType).plural}`}
            </Link>
            <span mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
              {' — '}
              {formatDay(run.createdAt, { year: false })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
