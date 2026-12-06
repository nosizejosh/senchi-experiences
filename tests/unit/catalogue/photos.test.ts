import { describe, expect, it } from 'vitest'
import { cleanPhotos, photoSrc, photoSrcset } from '../../../layers/catalogue/shared/utils/photos'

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
