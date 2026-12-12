import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { BulkKind } from '../../../../data/imports/classify.ts'
import type { LastAction, ReviewModel, SectionKey } from '../../../../data/imports/review.ts'
import { routes } from '../../../../routes.ts'
import { Modal } from '../../../../ui/components/modal.tsx'
import { count } from '../../../../ui/shared/count.ts'
import { Button, Link, ToggleLabel } from '../../../../ui/shared/form-controls.tsx'
import { DiscardImport } from '../discard-import.tsx'
import { groupAnchor, rowAnchor, SAVE_ANCHOR } from './anchors.ts'
import { Answer } from './answer.tsx'

// The pinned drawer: a checklist of the sections and the one Save, which asks
// first only when something would go in unchecked or be left out. CSS-only: a
// hidden checkbox opens it, and its state survives in-place reloads.
const DRAWER_TOGGLE = 'import-drawer-toggle'
const CONFIRM_TOGGLE = 'import-confirm-toggle'

// Checked means "not the default": open on a phone, closed on desktop.
const drawerOpen = `&:has(#${DRAWER_TOGGLE}:checked)`
const drawerStyle = css({
  position: 'sticky',
  bottom: 0,
  zIndex: 10,
  background: 'var(--paper)',
  borderTop: '1px solid var(--rule)',
  boxShadow: '0 -6px 12px -10px rgba(0, 0, 0, 0.35)',
  marginTop: '24px',
  padding: '8px 0',
  '& .drawer-check': { position: 'absolute', width: 0, height: 0, opacity: 0, pointerEvents: 'none' },
  '& .drawer-panel': { display: 'none', maxHeight: '45vh', overflowY: 'auto', padding: '4px 0 10px' },
  '& .drawer-arrow::before': { content: '"▲"' },
  // Here, not in its own css(): each css() is its own cascade layer.
  '& .drawer-row': { display: 'flex', alignItems: 'center', gap: '8px 12px', padding: '8px 0 4px' },
  '& .drawer-label': { fontSize: '13px', color: 'var(--soft)' },
  [`${drawerOpen} .drawer-panel`]: { display: 'block' },
  [`${drawerOpen} .drawer-arrow::before`]: { content: '"▼"' },
  // Points at the checklist's accepts only while they're out of sight.
  '& .drawer-hint': { display: 'block', paddingLeft: '19px', color: 'var(--accent)', fontSize: '12px' },
  [`${drawerOpen} .drawer-hint`]: { display: 'none' },
  '@media (min-width: 720px)': {
    '& .drawer-panel': { display: 'block' },
    '& .drawer-arrow::before': { content: '"▼"' },
    '& .drawer-hint': { display: 'none' },
    [`${drawerOpen} .drawer-panel`]: { display: 'none' },
    [`${drawerOpen} .drawer-arrow::before`]: { content: '"▲"' },
    [`${drawerOpen} .drawer-hint`]: { display: 'block' },
  },
} as Parameters<typeof css>[0])

export interface DrawerSection {
  key: SectionKey
  title: string
  href: string
  total: number
  open: number
  bulk: { kind: BulkKind; count: number; accepted: number; what: string } | null
}

// The drawer's one-line record of the latest answer, with its way back.
function LastLine(handle: Handle<{ batchId: string; last: LastAction }>) {
  return () => {
    const { batchId, last } = handle.props
    const muted = css({ color: 'var(--muted)' })
    const undo = (action: string, fields: Record<string, string>) => (
      <form method="post" action={action} data-in-place>
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <Button type="submit" variant="link">
          Undo
        </Button>
      </form>
    )

    let mark: string, text: RemixNode, end: RemixNode
    if (last.kind === 'answered') {
      const { row } = last.entry
      mark = row.state === 'skipped' ? '✕' : '✓'
      text = <Answer entry={last.entry} />
      end = undo(routes.profile.imports.resolve.href({ batchId, rowId: String(row.id) }), {
        action: 'reopen',
        anchor: rowAnchor(row.id),
      })
    } else if (last.kind === 'accepted') {
      mark = '✓'
      text = (
        <>
          Accepted {last.count}
          <span mix={muted}> · {BULK_WHAT[last.bulk]}</span>
        </>
      )
      end = undo(routes.profile.imports.bulk.href({ batchId }), { kind: last.bulk, undo: '1' })
    } else {
      // With the text-style selector: on its own, iOS draws ↩ as an emoji.
      mark = '↩\uFE0E'
      const [only] = last.rows
      const one = last.rows.length === 1
      text = (
        <>
          {one ? only!.title : last.rows.length}
          <span mix={muted}> {one ? 'is' : 'are'} back</span>
        </>
      )
      end = (
        <Link href={`#${one ? rowAnchor(only!.id) : groupAnchor(last.section)}`} variant="subtle">
          Show {one ? 'it' : 'them'}
        </Link>
      )
    }

    return (
      <div
        mix={css({
          display: 'flex',
          alignItems: 'baseline',
          gap: '8px',
          fontSize: '13px',
          color: 'var(--soft)',
          padding: '8px 0 6px',
          borderBottom: '1px solid var(--rule-soft)',
        })}
      >
        <span
          aria-hidden="true"
          mix={css({ width: '1em', color: mark === '✓' ? 'var(--success)' : 'var(--muted)' })}
        >
          {mark}
        </span>
        <span
          mix={css({
            flex: '1 1 auto',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          })}
        >
          {text}
        </span>
        {end}
      </div>
    )
  }
}

export function ReviewDrawer(
  handle: Handle<{
    batchId: string
    last: LastAction | null
    sections: DrawerSection[]
    unchecked: number
    leftOut: number
    save: number
    singular: string
    plural: string
  }>,
) {
  return () => {
    const { batchId, last, sections, unchecked, leftOut, save, singular, plural } = handle.props
    const needsConfirm = unchecked > 0 || leftOut > 0
    const saveLabel = save > 0 ? 'Save' : 'Finish'
    const confirmLabel = save > 0 ? `Yes, save ${count(save, singular, plural)}` : 'Yes, finish'

    const progress =
      sections.length === 0 ? 'Nothing to review' : unchecked > 0 ? `${unchecked} unchecked` : 'All checked'
    const quickAccepts = sections.filter(
      (section) => section.open > 0 && section.bulk && section.bulk.count > 0 && section.bulk.accepted === 0,
    ).length

    const saveForm = (label: string) => (
      <form method="post" action={routes.profile.imports.save.href({ batchId })}>
        <Button type="submit" variant="primary">
          {label}
        </Button>
      </form>
    )

    return (
      <div id={SAVE_ANCHOR} mix={drawerStyle}>
        <input
          type="checkbox"
          id={DRAWER_TOGGLE}
          class="drawer-check"
          aria-label="Show the review checklist"
        />
        {/* Always present, so the drawer's children keep their positions across reloads. */}
        <div>{last && <LastLine batchId={batchId} last={last} />}</div>

        <div class="drawer-panel">
          <ul mix={css({ listStyle: 'none', margin: 0, padding: 0 })}>
            {sections.map((section) => (
              <li
                key={section.key}
                mix={css({
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'baseline',
                  gap: '4px 8px',
                  padding: '4px 0',
                  fontSize: '14px',
                  borderBottom: '1px solid var(--rule-soft)',
                })}
              >
                <span
                  aria-hidden="true"
                  mix={css({ width: '1em', color: section.open ? 'var(--muted)' : 'var(--success)' })}
                >
                  {section.open ? '○' : '✓'}
                </span>
                {section.open ? (
                  <Link href={section.href} mix={css({ flex: '1 1 auto' })}>
                    {section.title}
                  </Link>
                ) : (
                  <span mix={css({ flex: '1 1 auto', color: 'var(--muted)' })}>{section.title}</span>
                )}
                <span mix={css({ color: 'var(--muted)', fontSize: '13px', whiteSpace: 'nowrap' })}>
                  {section.open === 0
                    ? `all ${section.total} done`
                    : section.key === 'not_found'
                      ? `${section.open} left · not saved`
                      : `${section.open} of ${section.total} left`}
                </span>
                {/* A done section's ✓ says enough; its accept moves to the answered list. */}
                {section.open > 0 &&
                  section.bulk &&
                  (section.bulk.count > 0 || section.bulk.accepted > 0) && (
                    <div mix={css({ flex: '1 0 100%', paddingLeft: 'calc(1em + 8px)' })}>
                      <BulkAccept batchId={batchId} {...section.bulk} />
                    </div>
                  )}
              </li>
            ))}
          </ul>
        </div>

        <div class="drawer-row">
          <ToggleLabel
            for={DRAWER_TOGGLE}
            tapArea
            class="drawer-label"
            mix={css({ flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap' })}
          >
            <span
              class="drawer-arrow"
              aria-hidden="true"
              mix={css({ marginRight: '6px', color: 'var(--muted)' })}
            />
            {progress}
            {quickAccepts > 0 && (
              <span class="drawer-hint">{count(quickAccepts, 'quick accept', 'quick accepts')} in here</span>
            )}
          </ToggleLabel>
          <div mix={css({ display: 'flex', alignItems: 'center', gap: '14px', flex: '0 0 auto' })}>
            <DiscardImport
              href={routes.profile.imports.discard.href({ batchId })}
              label="Discard"
              cancelLabel="Keep reviewing"
            >
              The matches and answers you've made here are thrown away. Nothing has been added to your log,
              and you can import again.
            </DiscardImport>
            {needsConfirm ? (
              // Opens the Modal below.
              <ToggleLabel for={CONFIRM_TOGGLE} variant="primary">
                {saveLabel}
              </ToggleLabel>
            ) : (
              saveForm(saveLabel)
            )}
          </div>
        </div>

        {needsConfirm && (
          <Modal
            id={CONFIRM_TOGGLE}
            closeButton={false}
            title={unchecked > 0 ? `Save with ${unchecked} unchecked?` : 'Save the rest?'}
          >
            <p mix={css({ margin: '0 0 16px' })}>
              {save > 0
                ? `${count(save, singular, plural)} go into your log.`
                : 'Nothing new goes into your log.'}
              {unchecked > 0 && ` ${unchecked} of them unchecked, saved as we matched them.`}
              {leftOut > 0 && ` ${leftOut} left out.`}
            </p>
            <div
              mix={css({
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '10px',
              })}
            >
              {saveForm(confirmLabel)}
              <ToggleLabel for={CONFIRM_TOGGLE} variant="link">
                Go back
              </ToggleLabel>
            </div>
          </Modal>
        )}
      </div>
    )
  }
}

// Each section's one-tap accept; which rows it covers is bulkKind's call.
const SECTION_BULK: Partial<Record<SectionKey, BulkKind>> = {
  title_differs: 'subtitle',
  no_year: 'sole',
  year_drift: 'year',
}

const BULK_WHAT: Record<BulkKind, string> = {
  subtitle: 'your title plus a subtitle',
  sole: 'the only film by that name',
  year: 'within a year of your file',
}

export function bulkFor(key: SectionKey, model: ReviewModel): DrawerSection['bulk'] {
  const kind = SECTION_BULK[key]
  if (!kind) return null
  return {
    kind,
    what: BULK_WHAT[kind],
    count: model.bulk[kind].length,
    accepted: model.accepted[kind].length,
  }
}

export function acceptedBy(key: SectionKey, model: ReviewModel): DrawerSection['bulk'] {
  const bulk = bulkFor(key, model)
  return bulk && bulk.accepted > 0 ? bulk : null
}

// A submit button drawn as a checkbox, so it works without JS. Pressed again
// once ticked, it unticks and the accepted rows come back as cards.
export function BulkAccept(
  handle: Handle<{
    batchId: string
    kind: BulkKind
    count: number
    accepted: number
    what: string
  }>,
) {
  return () => {
    const { batchId, kind, count, accepted, what } = handle.props
    const ticked = accepted > 0
    const n = ticked ? accepted : count
    return (
      <form method="post" action={routes.profile.imports.bulk.href({ batchId })} data-in-place>
        <input type="hidden" name="kind" value={kind} />
        {ticked && <input type="hidden" name="undo" value="1" />}
        <Button type="submit" variant="checkline" ticked={ticked} aria-pressed={ticked ? 'true' : 'false'}>
          <span class="checkline-box" aria-hidden="true" />
          Accept {n} · {what}
        </Button>
      </form>
    )
  }
}
