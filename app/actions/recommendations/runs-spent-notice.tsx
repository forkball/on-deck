import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { spentAllowance, type DailyRunAllowance } from '../../data/recommendations/dailyLimit.ts'
import { card } from '../../ui/shared/card.ts'

// Null while any are left. One limit covers a shortlist and a ranking, so both
// say it the same way.
export function runsSpentMessage(dailyRuns: DailyRunAllowance): string | null {
  const spent = spentAllowance(dailyRuns)
  return spent && `You've used today's ${spent.limit} runs. The next one frees up in about ${spent.wait}.`
}

export function RunsSpentNotice(handle: Handle<{ dailyRuns: DailyRunAllowance }>) {
  return () => {
    const message = runsSpentMessage(handle.props.dailyRuns)
    return message && <p mix={css({ ...card({ padding: 'row' }), margin: '0 0 16px' })}>{message}</p>
  }
}
