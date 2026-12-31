import type { Handle } from 'remix/component'
import { css } from 'remix/component'

// Long enough to read a line before the next one takes its place.
const DETAIL_MS = 5000

const detailStyle = css({
  '@keyframes detail-in': { from: { opacity: 0, transform: 'translateY(3px)' }, to: { opacity: 1 } },
  display: 'block',
  fontSize: '13px',
  fontWeight: 'normal',
  color: 'var(--soft)',
  animation: 'detail-in 0.4s ease-out',
  '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
})

// How long a wait has gone on, as 1:05.
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

// What a wait involves, a line at a time. Hidden from screen readers, which
// would otherwise be read a new one every few seconds.
export function WaitingDetail(handle: Handle<{ lines: string[]; elapsedMs: number }>) {
  return () => {
    const { lines, elapsedMs } = handle.props
    if (lines.length === 0) return null
    const turn = Math.floor(elapsedMs / DETAIL_MS) % lines.length
    return (
      <span key={turn} aria-hidden="true" mix={detailStyle}>
        {lines[turn]}
      </span>
    )
  }
}
