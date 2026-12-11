// The header over an admin table's column of row buttons: named for a screen
// reader, blank on the page, where the buttons say what they do.
export function ActionsHeading() {
  return () => (
    <th class="count">
      <span class="visually-hidden">Actions</span>
    </th>
  )
}
