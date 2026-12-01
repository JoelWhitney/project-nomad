import type { ChatSource } from '../../types/chat.js'
import type { RetrievedChunk } from '../../types/rag.js'
import { Archive } from '@openzim/libzim'
import { realpath, stat } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { isValidZimFile, ZIM_STORAGE_PATH } from '../utils/fs.js'
import { indexZimImages, rankZimImages, type ZimImage } from '../utils/zim_images.js'

const cache = new Map<string, { version: string; images: ZimImage[] }>()
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])

async function findZimSourceImage(
  source: string,
  articlePath: string,
  articleTitle: string,
  sectionTitles: string[],
  query: string
): Promise<{ path: string; caption: string } | undefined> {
  try {
    const root = await realpath(join(process.cwd(), ZIM_STORAGE_PATH))
    const file = await realpath(resolve(source))
    if (!file.startsWith(root + sep) || !file.endsWith('.zim')) return
    const stats = await stat(file)
    if (!stats.isFile()) return

    const key = JSON.stringify([file, articlePath])
    const version = [stats.ino, stats.size, stats.mtimeMs, stats.ctimeMs].join(':')
    let indexed = cache.get(key)
    if (indexed?.version !== version) {
      if (!(await isValidZimFile(file))) return
      const archive = new Archive(file)
      const entry = archive.getEntryByPath(articlePath)
      const item = entry.getItem(true)
      if (!item.mimetype.startsWith('text/html') || item.size > 2_000_000) return

      const images = indexZimImages(item.data.data.toString('utf8'), item.path)
        .flatMap((image) => {
          try {
            const asset = archive.getEntryByPath(image.path).getItem(true)
            return imageTypes.has(asset.mimetype) && asset.size <= 10_000_000
              ? [{ ...image, path: asset.path }]
              : []
          } catch {
            return []
          }
        })
      indexed = { version, images }
      if (!cache.has(key) && cache.size >= 256) {
        const oldest = cache.keys().next()
        if (!oldest.done) cache.delete(oldest.value)
      }
      cache.set(key, indexed)
    }

    const [image] = rankZimImages(indexed.images, query, sectionTitles, articleTitle)
    if (image) return { path: image.path, caption: image.caption || image.alt }
  } catch {
    // Missing or replaced archives should not interrupt chat.
  }
}

export async function addZimSourceImages(
  sources: ChatSource[],
  chunks: RetrievedChunk[],
  query: string | null,
  answer: string
): Promise<void> {
  if (!query?.trim()) return
  const citedNumbers = new Set(
    Array.from(answer.matchAll(/\[([1-9]\d*)\]/g), (match) => Number(match[1]))
  )
  await Promise.all(sources.map(async (citation) => {
    if (citation.citationNumber === undefined || !citedNumbers.has(citation.citationNumber)) return
    const { source, articlePath } = citation
    if (!source || !articlePath) return

    const sections = chunks.flatMap(({ metadata }) =>
      metadata?.source === source && metadata.article_path === articlePath &&
      typeof metadata.section_title === 'string' ? [metadata.section_title] : []
    )
    const image = await findZimSourceImage(source, articlePath, citation.title, sections, query)
    if (image) citation.zimImage = image
  }))
}
