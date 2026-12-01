export interface PdfPageSpan {
  page: number
  startIndex: number
  endIndex: number
}

export function joinPdfPages(pages: { num: number; text: string }[]) {
  let offset = 0
  const spans = pages.map(({ num, text }) => {
    const startIndex = offset
    // TokenChunker counts Unicode code points as characters.
    const endIndex = startIndex + Array.from(text).length
    offset = endIndex + 2
    return { page: num, startIndex, endIndex }
  })
  return { text: pages.map(({ text }) => text).join('\n\n'), spans }
}

export function mostRelevantPdfPage(
  pages: PdfPageSpan[],
  chunk: { startIndex: number; endIndex: number }
): number | undefined {
  let bestPage: number | undefined
  let bestOverlap = 0
  for (const page of pages) {
    if (page.startIndex >= chunk.endIndex) break
    const overlap =
      Math.min(page.endIndex, chunk.endIndex) - Math.max(page.startIndex, chunk.startIndex)
    if (overlap > bestOverlap) {
      bestOverlap = overlap
      bestPage = page.page
    }
  }
  return bestPage
}
