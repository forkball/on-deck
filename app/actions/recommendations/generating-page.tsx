import type { Handle } from 'remix/component'

import { PHASE_DETAILS, phaseLabels, type GenerationPhase } from '../../data/recommendations/jobs.ts'
import { GenerationProgress } from '../../browser/generation-progress.tsx'
import { Page } from '../../ui/components/page.tsx'
import { routes } from '../../routes.ts'

export interface GeneratingPageProps {
  jobId: string
  phase: GenerationPhase
  phases: GenerationPhase[]
  memberCount: number
  status: string
  queuedAhead: number | null
  retrying: boolean
  elapsedMs: number
  error?: string
  statusHref: string
  // Ranking a list rather than making picks.
  ranking: boolean
  formHref: string
  displayName: string
}

// Server-rendered with the real current stage, and the <noscript> refresh keeps
// it advancing without JavaScript. The client entry only replaces full reloads
// with a quieter poll.
export function GeneratingPage(handle: Handle<GeneratingPageProps>) {
  return () => {
    const {
      jobId,
      phase,
      phases,
      memberCount,
      status,
      queuedAhead,
      retrying,
      elapsedMs,
      error,
      statusHref,
      ranking,
      formHref,
      displayName,
    } = handle.props
    const labels = phaseLabels(memberCount)

    return (
      <Page
        title={ranking ? 'Ranking your list' : 'Generating recommendations'}
        heading={ranking ? 'Ranking your list' : 'Putting your picks together'}
        displayName={displayName}
        head={
          // With the client entry running, this would reload the page under it.
          // Not once the run has failed: there is nothing left to wait for.
          error ? undefined : (
            <noscript>
              <meta httpEquiv="refresh" content="3" />
            </noscript>
          )
        }
      >
        <GenerationProgress
          statusHref={statusHref}
          formHref={formHref}
          formLabel={ranking ? 'Back to your list' : 'Back to recommendations'}
          homeHref={routes.home.href()}
          initialLabel={labels[phase]}
          initialPhase={phase}
          initialStatus={status}
          initialQueuedAhead={queuedAhead}
          initialRetrying={retrying}
          initialError={error ?? null}
          phases={phases}
          labels={labels}
          details={PHASE_DETAILS}
          initialElapsedMs={elapsedMs}
          key={jobId}
        />
      </Page>
    )
  }
}
