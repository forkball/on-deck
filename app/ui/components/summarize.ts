import { markdownToPlainText } from './markdown.tsx'

// Cut at a word, but only where that leaves most of the budget: a space at character
// 40 of 200 is not worth throwing away 160 characters to land on.
const SUMMARY_MAX = 200

// A catalogue description as a line or two of plain text.
export function summarize(overview: string): string {
  const text = markdownToPlainText(overview).replace(/\s+/g, ' ').trim()
  if (text.length <= SUMMARY_MAX) return text

  const cut = text.slice(0, SUMMARY_MAX)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > SUMMARY_MAX * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}
