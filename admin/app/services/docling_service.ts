import { createReadStream } from 'node:fs'
import { randomUUID } from 'node:crypto'
import axios from 'axios'
import type { DoclingProgress } from '../../types/rag.js'

interface DoclingPage {
  num: number
  text: string
}

interface DoclingResult {
  model: string
  pages: DoclingPage[]
}

export class DoclingService {
  constructor(private baseUrl: string) {}

  async convertPdf(
    filepath: string,
    onProgress?: (progress: DoclingProgress) => Promise<void>
  ): Promise<DoclingResult> {
    const url = new URL('/convert', this.baseUrl)
    const file = createReadStream(filepath)
    const progressAbort = new AbortController()
    let polling: Promise<void> | undefined
    let previousProgress: DoclingProgress | undefined
    let timer: ReturnType<typeof setInterval> | undefined

    if (onProgress) {
      const id = randomUUID()
      url.searchParams.set('conversion_id', id)
      const progressUrl = new URL(`/progress/${id}`, this.baseUrl)
      timer = setInterval(() => {
        if (polling) return
        polling = axios.get<DoclingProgress>(progressUrl.href, {
          maxRedirects: 0,
          timeout: 2000,
          signal: progressAbort.signal,
        }).then(async ({ data }) => {
          if (
            progressAbort.signal.aborted ||
            (data?.phase !== 'queued' && data?.phase !== 'converting') ||
            (data.phase === previousProgress?.phase &&
              data.completedPages === previousProgress?.completedPages &&
              data.totalPages === previousProgress?.totalPages)
          ) return

          await onProgress(data)
          previousProgress = data
        }).catch(() => {
          // Reporting is best effort. Older Docling images lack the endpoint.
        }).finally(() => {
          polling = undefined
        })
      }, 1000)
    }
    try {
      const response = await axios.post<Partial<DoclingResult> | null>(url.href, file, {
        headers: { 'Content-Type': 'application/pdf' },
        maxRedirects: 0,
        validateStatus: () => true,
        // Two embedding jobs can reach Docling concurrently. Allow for one
        // conversion ahead of this request plus the request's own conversion.
        signal: AbortSignal.timeout(60 * 60 * 1000),
      })

      if (response.status < 200 || response.status >= 300) {
        throw new Error(`Docling conversion failed (HTTP ${response.status})`)
      }

      const result = response.data
      if (
        typeof result?.model !== 'string' ||
        !Array.isArray(result.pages) ||
        !result.pages.every(
          (page, index, pages) =>
            page &&
            Number.isSafeInteger(page.num) &&
            page.num > (pages[index - 1]?.num ?? 0) &&
            typeof page.text === 'string'
        ) ||
        !result.pages.some(({ text }) => text.trim())
      ) {
        throw new Error('Docling returned invalid or empty PDF text')
      }

      return { model: result.model, pages: result.pages }
    } finally {
      clearInterval(timer)
      progressAbort.abort()
      file.destroy()
      await polling
    }
  }
}
