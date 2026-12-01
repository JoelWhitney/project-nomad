import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { getChatSourceLink, getChatSourcePreview } from '../../inertia/lib/chat_source_link.js'

const origin = 'http://nomad.lan'
const upload = { source: '/app/storage/kb_uploads/field notes #1.pdf', title: 'field notes #1.pdf' }

test('links saved upload citations to the exact file under a custom File Manager URL', () => {
  assert.deepEqual(getChatSourceLink(upload, origin, 'https://apps.lan/file-manager/'), {
    href: 'https://apps.lan/file-manager/files/kb_uploads/field%20notes%20%231.pdf',
  })
})

test('explains why an upload citation cannot be opened without File Manager', () => {
  assert.deepEqual(getChatSourceLink(upload, origin), {
    unavailable: 'File Manager is unavailable.',
  })
})

test('links a ZIM article to the archive reader with its encoded path', () => {
  const citation = {
    source: '/app/storage/zim/Guide + Maps_2026-01.zim',
    articlePath: 'A/Water & sanitation',
    title: 'Water & sanitation',
  }
  assert.deepEqual(getChatSourceLink(citation, origin, undefined, '/kiwix'), {
    href: 'http://nomad.lan/kiwix/viewer#guide_plus_maps_2026-01/A/Water%20%26%20sanitation',
  })
})

test('keeps legacy archive and unsupported source citations as plain text', () => {
  assert.deepEqual(
    getChatSourceLink({ title: 'Wiki', source: '/app/storage/zim/wiki.zim' }, origin, undefined, '/kiwix'),
    {}
  )
  assert.deepEqual(
    getChatSourceLink({ title: 'NOMAD', source: '/app/README.md' }, origin, '/file-manager'),
    {}
  )
})

test('does not link uploads outside the mounted directory', () => {
  assert.deepEqual(
    getChatSourceLink({ ...upload, source: '/app/storage/kb_uploads/../private.db' }, origin, '/file-manager'),
    {}
  )
})

test('previews a cited upload image or the exact indexed PDF page', () => {
  const image = { source: '/app/storage/kb_uploads/pump #1.png', title: 'Pump diagram' }
  assert.deepEqual(getChatSourcePreview(image), {
    src: '/api/rag/files/preview?source=%2Fapp%2Fstorage%2Fkb_uploads%2Fpump+%231.png',
    caption: 'Pump diagram',
  })

  const preview = getChatSourcePreview({ ...upload, pdfPage: 7 })
  assert.equal(preview?.caption, 'field notes #1.pdf · Page 7')
  assert.equal(new URL(preview!.src, origin).searchParams.get('page'), '7')
})

test('keeps legacy PDFs and external images as ordinary citations', () => {
  assert.equal(getChatSourcePreview(upload), undefined)
  assert.equal(getChatSourcePreview({ ...upload, pdfPage: 2.5 }), undefined)
  assert.equal(
    getChatSourcePreview({ source: 'https://example.com/photo.png', title: 'External photo' }),
    undefined
  )
})

test('uses Kiwix to serve an indexed ZIM image under the configured URL prefix', () => {
  const citation = {
    title: 'Sand filter',
    source: '/app/storage/zim/Water Guides.zim',
    articlePath: 'A/Filter',
    zimImage: { path: 'I/Sand filter.webp', caption: 'Sand filter cross-section' },
  }
  assert.deepEqual(getChatSourcePreview(citation, origin, '/library'), {
    src: 'http://nomad.lan/library/raw/water_guides/content/I/Sand%20filter.webp',
    caption: 'Sand filter cross-section',
  })
  assert.equal(getChatSourcePreview(citation, origin), undefined)
})
