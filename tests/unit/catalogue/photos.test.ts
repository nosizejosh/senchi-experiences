import { describe, expect, it } from 'vitest'
import { ownPhotoAddress, ownPhotoId, photoAbsolute, photoSrc, photoSrcset } from '../../../layers/catalogue/shared/utils/photos'
import { cleanPhotos } from '../../../layers/catalogue/shared/utils/photosCheck'

describe('cleanPhotos (#193)', () => {
  it('keeps https photos with alt text and trims them', () => {
    expect(cleanPhotos([{ src: ' https://images.unsplash.com/photo-1 ', alt: ' A boat on the lake ', credit: ' Ato Aikins on Unsplash ' }, { src: 'https://cdn.example.com/b.jpg', alt: 'Lunch', credit: '' }]))
      .toEqual({ photos: [{ src: 'https://images.unsplash.com/photo-1', alt: 'A boat on the lake', credit: 'Ato Aikins on Unsplash' }, { src: 'https://cdn.example.com/b.jpg', alt: 'Lunch' }] })
  })

  it('refuses http, bare words, missing alt text, repeats and too many', () => {
    expect(cleanPhotos([{ src: 'http://x.com/a.jpg', alt: 'A boat' }])).toEqual({ error: 'Photo 1: use a full https:// link' })
    expect(cleanPhotos([{ src: 'boat.jpg', alt: 'A boat' }])).toEqual({ error: 'Photo 1: use a full https:// link' })
    expect(cleanPhotos([{ src: 'https://x.com/a.jpg', alt: '' }])).toEqual({ error: 'Photo 1: say what the photo shows (3 to 200 characters)' })
    expect(cleanPhotos([{ src: 'https://x.com/a.jpg', alt: 'A boat' }, { src: 'https://x.com/a.jpg', alt: 'Again' }])).toEqual({ error: 'Photo 2 is already in the list' })
    expect(cleanPhotos(Array.from({ length: 7 }, (_, i) => ({ src: `https://x.com/${i}.jpg`, alt: 'A boat' })))).toEqual({ error: 'Up to 6 photos' })
    expect(cleanPhotos('nope')).toEqual({ error: 'Photos must be a list' })
  })
})

describe('photoSrc and photoSrcset', () => {
  it('asks Unsplash for the width, replacing any size already in the link', () => {
    expect(photoSrc('https://images.unsplash.com/photo-1?w=3000&q=60', 640)).toBe('https://images.unsplash.com/photo-1?w=640&q=70&auto=format&fit=crop')
    expect(photoSrcset('https://images.unsplash.com/photo-1', [320, 640])).toBe('https://images.unsplash.com/photo-1?w=320&q=70&auto=format&fit=crop 320w, https://images.unsplash.com/photo-1?w=640&q=70&auto=format&fit=crop 640w')
  })

  it('leaves other hosts alone', () => {
    expect(photoSrc('https://cdn.example.com/a.jpg?v=2', 640)).toBe('https://cdn.example.com/a.jpg?v=2')
    expect(photoSrcset('https://cdn.example.com/a.jpg', [320])).toBeNull()
  })
})

describe('a partner\'s uploaded photo (#744)', () => {
  const id = '01a2a979-1b82-7174-957a-f83b59b5c7c5'
  const src = `/api/photos/${id}/1600.webp`

  it('is known by its address, and nothing that only looks like it', () => {
    expect(ownPhotoAddress(id)).toBe(src)
    expect(ownPhotoId(src)).toBe(id)
    for (const no of [`https://x.com${src}`, `${src}?a=1`, `/api/photos/${id}/1600.jpg`, `/api/photos/../${id}/1600.webp`, '/api/photos/x/1600.webp', '']) expect(ownPhotoId(no)).toBeNull()
  })

  it('stays on a product that has it, and goes on no other', () => {
    const photo = { src, alt: 'Guests on the ridge' }
    expect(cleanPhotos([photo], [src])).toEqual({ photos: [photo] })
    expect(cleanPhotos([photo])).toEqual({ error: 'Photo 1: use a full https:// link' })
    expect(cleanPhotos([photo], [ownPhotoAddress('01a2a979-1b82-7174-957a-000000000000')])).toEqual({ error: 'Photo 1: use a full https:// link' })
    // Only our own addresses can be let through this way
    expect(cleanPhotos([{ src: 'javascript:alert(1)', alt: 'A boat' }], ['javascript:alert(1)'])).toEqual({ error: 'Photo 1: use a full https:// link' })
  })

  it('comes at the nearest width kept, never one that isn\'t there', () => {
    expect([160, 480, 640, 1280, 4096].map(w => photoSrc(src, w).split('/').at(-1))).toEqual(['480.webp', '480.webp', '750.webp', '1600.webp', '1600.webp'])
    expect(photoSrcset(src, [320, 640])).toBe(`/api/photos/${id}/480.webp 480w, /api/photos/${id}/750.webp 750w, /api/photos/${id}/1080.webp 1080w, /api/photos/${id}/1600.webp 1600w`)
  })

  it('has the site in front for anyone outside it; a link stays a link', () => {
    expect(photoAbsolute(src, 'https://senchi.example/')).toBe(`https://senchi.example${src}`)
    expect(photoAbsolute('https://x.com/a.jpg', 'https://senchi.example')).toBe('https://x.com/a.jpg')
  })
})
