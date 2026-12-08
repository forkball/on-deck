import type { Handle, Props, RemixNode } from 'remix/component'
import { css } from 'remix/component'

// Rendered on both sides, so it lives in app/ui/shared — the narrow slice of
// app/ui the asset allowlist covers — rather than app/ui/components, which
// reaches routes and the media-type registry and so can't be bundled.

// Stacks the label above its control and makes the control span the field:
// a block label, its text a block line, and UIkit's controls full width.
export const fieldStyle = css({
  display: 'block',
  width: '100%',
  // Targeted by class rather than `& > span`, which would also catch the
  // hint and fight its own margin.
  '& > .field-label': {
    display: 'block',
    marginBottom: '4px',
  },
  '& select, & input, & textarea': {
    display: 'block',
    width: '100%',
  },
  // Vertical only. A textarea defaults to `resize: both`, which lets it be
  // dragged wider than the field it sits in — undoing the `width: 100%` above
  // and pushing it out past the form. Growing taller is the useful half and
  // costs the layout nothing.
  '& textarea': {
    resize: 'vertical',
  },
})

const labelTextStyle = css({ fontSize: '13px', color: 'var(--soft)' })
export const hintStyle = css({ display: 'block', margin: '4px 0 0', fontSize: '12px', color: 'var(--muted)' })
const errorStyle = css({ display: 'block', margin: '4px 0 0', fontSize: '12px', color: 'var(--danger)' })

export interface FieldProps {
  label: string
  children?: RemixNode
  // Helper text under the control — e.g. explaining what a filter does.
  hint?: RemixNode
  // Why this field was rejected, rendered under the control. Sits inside the
  // <label> so a screen reader reads it with the field it belongs to.
  error?: string
  // For a control whose purpose its surroundings already show — a search box
  // under a "Search movies" heading. The label is still there for a screen
  // reader, which a placeholder is not; it just isn't drawn.
  labelHidden?: boolean
  // Layout only, as on every control: where the field sits in its row.
  mix?: Props<'label'>['mix']
}

// The single way to render a labelled control. Every text input, select and
// textarea in the app goes through this so they can't drift apart.
export function Field(handle: Handle<FieldProps>) {
  return () => {
    const { label, children, hint, error, labelHidden, mix } = handle.props

    return (
      <label mix={[fieldStyle, mix]}>
        <span class={labelHidden ? 'visually-hidden' : 'field-label'} mix={labelTextStyle}>
          {label}
        </span>
        {children}
        {error && <span mix={errorStyle}>{error}</span>}
        {hint && <span mix={hintStyle}>{hint}</span>}
      </label>
    )
  }
}
