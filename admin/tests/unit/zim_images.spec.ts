import * as assert from 'node:assert/strict'
import { test } from 'node:test'
import { indexZimImages, rankZimImages } from '../../app/utils/zim_images.js'

test('indexes local ZIM images with captions, alt text, and section headings', () => {
  const images = indexZimImages(`
    <h2>Slow sand filtration <span class="mw-editsection">[edit]</span></h2>
    <figure><img src="../I/Slow%20sand.webp" alt="Layers of sand">
    <figcaption>Slow sand filter cross-section</figcaption></figure>
    <img src="//example.com/filter.png" alt="Remote filter">
    <img src="../I/icon.png" width="24" alt="Filter icon">
    <h2>References</h2><img src="../I/reference.png" alt="Filter reference">
  `, 'A/Water')
  assert.deepEqual(images, [{
    path: 'I/Slow sand.webp',
    caption: 'Slow sand filter cross-section',
    alt: 'Layers of sand',
    section: 'Slow sand filtration',
  }])
})

test('prefers a matching image in a retrieved section and skips unrelated images', () => {
  const html = `
    <h2>Overview</h2><img src="overview.png" alt="Sand filter">
    <h2>Construction</h2><img src="details.png" alt="Sand layers in the filter">
    <h2>Maintenance</h2><img src="cleaning.png" alt="Cleaning equipment">
  `
  const images = indexZimImages(html, 'Water')
  assert.deepEqual(
    rankZimImages(images, 'sand filters', ['Construction'], 'Water').map(({ path }) => path),
    ['details.png', 'overview.png']
  )
  assert.deepEqual(rankZimImages(images, 'charcoal', ['Construction'], 'Water'), [])
})
