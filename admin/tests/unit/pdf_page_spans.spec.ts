import * as assert from 'node:assert/strict'
import { test } from 'node:test'
import { joinPdfPages, mostRelevantPdfPage } from '../../app/utils/pdf_page_spans.js'

test('assigns a chunk spanning multiple PDF pages to the page with the most text', () => {
  const { text, spans } = joinPdfPages([
    { num: 1, text: 'Page one' },
    { num: 2, text: '' },
    { num: 3, text: 'Page three' },
  ])

  assert.equal(text, 'Page one\n\n\n\nPage three')
  assert.equal(mostRelevantPdfPage(spans, { startIndex: 0, endIndex: 9 }), 1)
  assert.equal(mostRelevantPdfPage(spans, { startIndex: 6, endIndex: 18 }), 3)
  assert.equal(mostRelevantPdfPage(spans, { startIndex: 8, endIndex: 12 }), undefined)
})

test('counts Unicode characters the same way as the embedding tokenizer', () => {
  const { spans } = joinPdfPages([
    { num: 1, text: '💧' },
    { num: 2, text: 'Water' },
  ])
  assert.equal(spans[1].startIndex, 3)
  assert.equal(mostRelevantPdfPage(spans, { startIndex: 3, endIndex: 4 }), 2)
})
