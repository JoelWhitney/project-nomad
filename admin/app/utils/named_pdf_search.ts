import { basename } from 'node:path'

function uploadAlias(name: string): string {
  return name.replace(/-[\da-f]{12}\.pdf$/i, '')
}

export function findNamedPdfSearch(question: string, paths: string[]) {
  const pdfs = paths.flatMap((path) => {
    const name = basename(path).toLowerCase()
    return name.endsWith('.pdf') ? [{ path, name, alias: uploadAlias(name) }] : []
  })
  const names = [...new Set(pdfs.flatMap(({ name, alias }) => [name, alias]))]
    .filter((name) => name.endsWith('.pdf'))
    .sort((a, b) => b.length - a.length)

  const sources = new Set<string>()
  let query = question
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}_.-])${escaped}(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])`,
      'giu'
    )
    const withoutName = query.replace(pattern, ' ')
    if (query !== withoutName) {
      const exact = pdfs.filter((pdf) => pdf.name === name)
      for (const pdf of exact.length > 0 ? exact : pdfs.filter((pdf) => pdf.alias === name)) {
        sources.add(pdf.path)
      }
      query = withoutName
    }
  }

  if (sources.size === 0) return undefined
  query = query.replace(/^\s*(?:according to|in|from)\s+["'`]*\s*["'`]*\s*[,;:]?\s*/i, '')
  query = query.replace(/\s+/g, ' ').trim()
  return {
    query: /[\p{L}\p{N}]/u.test(query) ? query : question,
    sources: [...sources],
  }
}
