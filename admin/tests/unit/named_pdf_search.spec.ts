import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findNamedPdfSearch } from '../../app/utils/named_pdf_search.js'

const alpine = '/app/storage/kb_uploads/Alpine-Living-2008.pdf-7feb44722b6b.pdf'

test('scopes the Alpine Living question to its full stored PDF filename', () => {
  assert.deepEqual(
    findNamedPdfSearch(
      'According to Alpine-Living-2008.pdf-7feb44722b6b.pdf, why does BMC recommends closed cell foam pads',
      [alpine, '/app/storage/kb_uploads/Alpine-Living-2008.pdf']
    ),
    {
      query: 'why does BMC recommends closed cell foam pads',
      sources: [alpine],
    }
  )
})

test('handles quoted filenames with spaces, mixed case, and punctuation', () => {
  const path = '/app/storage/kb_uploads/Water Filters (2025).pdf'
  assert.deepEqual(findNamedPdfSearch('In "water filters (2025).PDF", what is a prefilter?', [path]), {
    query: 'what is a prefilter?',
    sources: [path],
  })
})

test('leaves ordinary searches and unknown or partial PDF names unscoped', () => {
  assert.equal(findNamedPdfSearch('What is closed cell foam?', [alpine]), undefined)
  assert.equal(findNamedPdfSearch('According to 7feb44722b6b.pdf, what is foam?', [alpine]), undefined)
  assert.equal(findNamedPdfSearch('Read Alpine-Living-2008.pdf-7feb44722b6b.pdf.txt', [alpine]), undefined)
})

test('resolves an original upload name to its suffixed indexed filename', () => {
  assert.deepEqual(findNamedPdfSearch('According to Alpine-Living-2008.pdf, why use foam?', [alpine]), {
    query: 'why use foam?',
    sources: [alpine],
  })
})

test('prefers an exact filename when an uploaded alias also matches', () => {
  const exact = '/app/storage/kb_uploads/Alpine-Living-2008.pdf'
  assert.deepEqual(findNamedPdfSearch('According to Alpine-Living-2008.pdf, why use foam?', [alpine, exact]), {
    query: 'why use foam?',
    sources: [exact],
  })
})
