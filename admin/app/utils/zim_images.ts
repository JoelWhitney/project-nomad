import * as cheerio from 'cheerio'
import { HTML_SELECTORS_TO_REMOVE } from '../../constants/zim_extraction.js'
import { isNonContentHeading } from './zim_html.js'

export interface ZimImage {
  path: string
  caption: string
  alt: string
  section: string
}

export function indexZimImages(html: string, articlePath: string): ZimImage[] {
  const $ = cheerio.load(html)
  for (const selector of HTML_SELECTORS_TO_REMOVE) $(selector).remove()

  const origin = 'https://archive.invalid'
  const article = origin + '/' + articlePath.split('/').map(encodeURIComponent).join('/')
  const images: ZimImage[] = []
  let section = 'Introduction'
  $('body').find('h2, h3, h4, img').each((_, element) => {
    const node = $(element)
    if (element.tagName !== 'img') {
      section = node.text().replace(/\[edit\]/gi, '').trim()
      return
    }

    if (images.length >= 100 || isNonContentHeading(section)) return
    const src = (node.attr('src') || node.attr('data-src'))?.trim()
    if (!src || /^(?:[a-z][a-z\d+.-]*:|[/\\]{2}|#)/i.test(src) || src.includes('\\')) return
    if (['width', 'height'].some((dimension) => {
      const value = node.attr(dimension)
      return value !== undefined && /^\d+$/.test(value) && Number(value) < 80
    })) return

    const figure = node.closest('figure, .thumb')
    const caption = figure.find('figcaption, .thumbcaption').first().text().replace(/\s+/g, ' ').trim()
    const alt = node.attr('alt')?.trim() ?? ''
    if (!caption && !alt) return

    try {
      const url = new URL(src, article)
      if (url.origin !== origin) return
      const path = decodeURIComponent(url.pathname.slice(1))
      if (!path || path.split('/').some((part) => !part || part === '.' || part === '..')) return
      images.push({ path, caption: caption.slice(0, 350), alt: alt.slice(0, 350), section })
    } catch {
      // Malformed image references cannot be previewed.
    }
  })
  return images
}

const stopWords = new Set(
  'about after also from have into more most only over show some than that their them then there these they this those what when where which will with would your image picture diagram'.split(' ')
)

function terms(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
      .filter((term) => !stopWords.has(term))
      .map((term) => term.replace(/s$/, ''))
      .filter((term) => !stopWords.has(term))
  )
}

export function rankZimImages(
  images: ZimImage[],
  query: string,
  sectionTitles: string[],
  articleTitle: string
): ZimImage[] {
  const queryTerms = terms(query)
  const sections = new Set(
    sectionTitles.filter((title) => title !== articleTitle).map((title) => title.toLowerCase())
  )
  return images.flatMap((image) => {
    const matches = [...terms(image.caption + ' ' + image.alt)].filter((term) => queryTerms.has(term)).length
    const sameSection = sections.has(image.section.toLowerCase())
    if (matches < (sameSection ? 1 : 2)) return []
    return [{ image, score: matches + (sameSection ? 2 : 0) }]
  }).sort((a, b) => b.score - a.score).map(({ image }) => image)
}
