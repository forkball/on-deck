import type { Handle } from 'remix/component'

import { Button } from '../../ui/shared/form-controls.tsx'

// A one-button form that sends DELETE (through the method-override field) to a
// row's own route: putting a member back on the rollout, revoking an admin,
// clearing a retired flag. Drawn as a link, since it sits at the end of a row.
export function DeleteForm(handle: Handle<{ action: string; label: string }>) {
  return () => (
    <form method="post" action={handle.props.action}>
      <input type="hidden" name="_method" value="DELETE" />
      <Button type="submit" variant="link">
        {handle.props.label}
      </Button>
    </form>
  )
}
