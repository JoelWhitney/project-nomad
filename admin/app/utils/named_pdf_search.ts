import { basename } from 'node:path'

export function findNamedPdfSearch(question: string, paths: string[]) {
  const names = [...new Set(paths.map((path) => basename(path)))]
    .filter((name) => /\.pdf$/i.test(name))
    .sort((a, b) => b.length - a.length)

  const matches = new Set<string>()
  let query = question
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_.-])${escaped}(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])`, 'giu')
    const withoutName = query.replace(pattern, ' ')
    if (query !== withoutName) {
      matches.add(name.toLowerCase())
      query = withoutName
    }
  }

  if (matches.size === 0) return undefined
  query = query.replace(/^\s*(?:according to|in|from)\s+["'`]*\s*["'`]*\s*[,;:]?\s*/i, '')
  query = query.replace(/\s+/g, ' ').trim()
  return {
    query: /[\p{L}\p{N}]/u.test(query) ? query : question,
    sources: paths.filter((path) => matches.has(basename(path).toLowerCase())),
  }
}
