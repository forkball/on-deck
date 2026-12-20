// "Science fiction" from a catalog's lowercase "science fiction": the first
// letter only, so the rest keeps its own case. In app/ui/shared so client
// entries can use it too.
export function capitalize(text: string): string {
  return text.replace(/^./, (c) => c.toUpperCase())
}
