// "genre", "genre and decade", "genre, decade and length" — no serial comma, as the
// rest of the copy is written. In app/ui/shared so client entries can use it too.
export function joinWithAnd(items: string[]): string {
  return items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
