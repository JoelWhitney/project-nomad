import * as assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Root } from 'mdast'
import { remarkChatCitations } from '../../inertia/lib/remark_chat_citations.js'

test('links known citation markers in prose and preserves unknown numbers, code, and links', () => {
  const existingLink = {
    type: 'link' as const,
    url: 'https://example.com/',
    children: [{ type: 'text' as const, value: 'Example [1]' }],
  }
  const code = { type: 'inlineCode' as const, value: '[1]' }
  const paragraph = {
    type: 'paragraph' as const,
    children: [{ type: 'text' as const, value: 'A claim [1],[2], and [99]. ' }, existingLink, code],
  }
  const tree: Root = { type: 'root', children: [paragraph] }
  remarkChatCitations(new Map([
    [1, { href: 'http://nomad.lan/files/guide.pdf', title: 'Guide' }],
    [2, { href: '#source-2', title: 'Offline source' }],
  ]))(tree)

  assert.deepEqual(paragraph.children, [
    { type: 'text', value: 'A claim ' },
    {
      type: 'link',
      url: 'http://nomad.lan/files/guide.pdf',
      title: 'Guide',
      children: [{ type: 'text', value: '[1]' }],
    },
    { type: 'text', value: ',' },
    {
      type: 'link',
      url: '#source-2',
      title: 'Offline source',
      children: [{ type: 'text', value: '[2]' }],
    },
    { type: 'text', value: ', and [99]. ' },
    existingLink,
    code,
  ])
})
