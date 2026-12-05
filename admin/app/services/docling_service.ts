import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'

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

  async convertPdf(filepath: string): Promise<DoclingResult> {
    const url = new URL('/convert', this.baseUrl)
    const file = createReadStream(filepath)
    try {
      const options: RequestInit & { duplex: 'half' } = {
        method: 'POST',
        body: Readable.toWeb(file) as ReadableStream<Uint8Array>,
        headers: { 'Content-Type': 'application/pdf' },
        redirect: 'error',
        duplex: 'half',
        signal: AbortSignal.timeout(30 * 60 * 1000),
      }
      const response = await fetch(url, options)

      if (!response.ok) {
        await response.body?.cancel()
        throw new Error(`Docling conversion failed (HTTP ${response.status})`)
      }

      const result = (await response.json()) as Partial<DoclingResult> | null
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
      file.destroy()
    }
  }
}
