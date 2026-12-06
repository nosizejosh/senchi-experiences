/**
 * An occasion's hero media (#113, D95): only safe links reach a src, a clip
 * needs a photo, and the hero falls back to the drawn postcard when the
 * guest is light on data.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanThemeMedia, heroMode, NO_MEDIA } from '../../../layers/themes/shared/utils/themeMedia'

const root = join(__dirname, '../../..')
const stock = JSON.parse(readFileSync(join(root, 'seeds/stock-photos.json'), 'utf8'))
const themes = JSON.parse(readFileSync(join(root, 'seeds/themes.json'), 'utf8')).themes as { slug: string, media?: unknown }[]

const photo = { src: 'https://images.unsplash.com/photo-1', alt: 'A boat on the Volta' }

describe('cleanThemeMedia', () => {
  it('keeps a photo and a clip', () => {
    expect(cleanThemeMedia({ photo, clip: { src: '/media/lake-day-out/loop.mp4', seconds: 6 } })).toEqual({ photo, clip: { src: '/media/lake-day-out/loop.mp4', seconds: 6 } })
  })
  it('gives a clip six seconds when it doesn\'t say', () => {
    expect(cleanThemeMedia({ photo, clip: { src: 'https://cdn.example.com/a.webm' } }).clip).toEqual({ src: 'https://cdn.example.com/a.webm', seconds: 6 })
  })
  it.each([
    ['no media', null],
    ['a photo without alt text', { photo: { src: photo.src } }],
    ['a plain http photo', { photo: { ...photo, src: 'http://example.com/a.jpg' } }],
    ['a script link', { photo: { ...photo, src: 'javascript:alert(1)' } }],
    ['a path outside /media', { photo: { ...photo, src: '/api/secret' } }],
    ['a path climbing out of /media', { photo: { ...photo, src: '/media/../api/x' } }],
    ['a clip without a photo', { clip: { src: '/media/a.mp4' } }]
  ])('shows nothing for %s', (_why, input) => {
    expect(cleanThemeMedia(input)).toEqual(NO_MEDIA)
  })
  it('drops a clip that isn\'t a short video file', () => {
    expect(cleanThemeMedia({ photo, clip: { src: '/media/a.gif' } }).clip).toBeNull()
    expect(cleanThemeMedia({ photo, clip: { src: '/media/a.mp4', seconds: 60 } }).clip).toBeNull()
  })
})

describe('heroMode', () => {
  const both = cleanThemeMedia({ photo, clip: { src: '/media/a.mp4' } })
  it('shows the drawn postcard without a photo, or when light on data', () => {
    expect(heroMode(NO_MEDIA, { light: false, quiet: false })).toBe('drawn')
    expect(heroMode(both, { light: true, quiet: false })).toBe('drawn')
  })
  it('offers See it move only with a clip, and never on quiet occasions', () => {
    expect(heroMode(both, { light: false, quiet: false })).toBe('clip')
    expect(heroMode(both, { light: false, quiet: true })).toBe('photo')
    expect(heroMode(cleanThemeMedia({ photo }), { light: false, quiet: false })).toBe('photo')
  })
})

describe('the seeds', () => {
  it('give stock heroes only to real themes, each a clean photo', () => {
    const slugs = new Set(themes.map(t => t.slug))
    for (const [slug, p] of Object.entries(stock.themeHeroes ?? {})) {
      expect(slugs.has(slug), slug).toBe(true)
      expect(cleanThemeMedia({ photo: p }).photo, slug).toEqual(p)
    }
  })
  it('leave the funeral weekend without a stock hero', () => {
    expect(stock.themeHeroes?.['funeral-weekend']).toBeUndefined()
  })
  it('only name media a page can show', () => {
    for (const t of themes) if (t.media) expect(cleanThemeMedia(t.media).photo, t.slug).not.toBeNull()
  })
})
