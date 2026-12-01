import type { ChatSource } from '../../types/chat.js'
import { classifyKbFile, sourceToDisplayName } from './kb_file_grouping.js'

function encodePath(path: string): string | undefined {
  const segments = path.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return
  return segments.map((segment) => encodeURIComponent(segment)).join('/')
}

function serviceUrl(base: string, path: string, origin: string, hash = ''): string | undefined {
  try {
    const url = new URL(base, origin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return
    url.pathname = url.pathname.replace(/\/+$/, '') + path
    url.hash = hash
    return url.href
  } catch {
    return
  }
}

function zimArchiveName(source: string): string {
  return sourceToDisplayName(source)
    .slice(0, -4)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replaceAll(' ', '_')
    .replaceAll('+', 'plus')
}

export function getChatSourceLink(
  citation: ChatSource,
  origin: string,
  fileBrowserUrl?: string,
  kiwixUrl?: string
): { href?: string; unavailable?: string } {
  const { source, articlePath } = citation
  if (!source) return {}

  const bucket = classifyKbFile(source)
  if (bucket === 'upload') {
    if (!fileBrowserUrl) return { unavailable: 'File Manager is unavailable.' }
    // File Browser mounts these files at /srv/kb_uploads, relative to its /srv root.
    const path = encodePath(source.slice('/app/storage/'.length))
    if (path) return { href: serviceUrl(fileBrowserUrl, '/files/' + path, origin) }
  }

  if (bucket === 'zim' && source.endsWith('.zim') && articlePath) {
    if (!kiwixUrl) return { unavailable: 'The archive reader is unavailable.' }
    const article = encodePath(articlePath)
    const archive = zimArchiveName(source)
    if (article && archive) {
      const destination = encodeURIComponent(archive) + '/' + article
      return { href: serviceUrl(kiwixUrl, '/viewer', origin, destination) }
    }
  }

  return {}
}

export function getChatSourcePreview(
  citation: ChatSource,
  origin?: string,
  kiwixUrl?: string
): { src: string; caption: string } | undefined {
  const { source, title, pdfPage, zimImage } = citation
  if (!source) return
  const bucket = classifyKbFile(source)
  if (bucket === 'zim' && source.endsWith('.zim') && zimImage && kiwixUrl && origin) {
    const archive = zimArchiveName(source)
    const path = encodePath(zimImage.path)
    if (!archive || !path) return
    const src = serviceUrl(kiwixUrl, `/raw/${encodeURIComponent(archive)}/content/${path}`, origin)
    if (src) return { src, caption: zimImage.caption }
    return
  }
  if (bucket !== 'upload') return

  const params = new URLSearchParams({ source })
  let caption = title
  if (/\.pdf$/i.test(source)) {
    if (pdfPage === undefined || !Number.isSafeInteger(pdfPage) || pdfPage < 1) return
    params.set('page', String(pdfPage))
    caption += ' · Page ' + pdfPage
  } else if (!/\.(?:jpe?g|png|gif|bmp|tiff|webp)$/i.test(source)) {
    return
  }

  return { src: '/api/rag/files/preview?' + params.toString(), caption }
}
