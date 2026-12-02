/**
 * Product photos by link (#193). Each has an https address, alt text (what
 * the photo shows, for screen readers) and an optional credit. The first is
 * the cover. Stock photos stand in for testing until real ones are uploaded
 * (#50); the database is truncated before go-live.
 */
export interface ProductPhoto { src: string, alt: string, credit?: string }

export const MAX_PHOTOS = 6

/** Checks and tidies photos from the back office; returns an error in plain words, or the clean list */
export function cleanPhotos(input: unknown): { photos: ProductPhoto[] } | { error: string } {
  if (!Array.isArray(input)) return { error: 'Photos must be a list' }
  if (input.length > MAX_PHOTOS) return { error: `Up to ${MAX_PHOTOS} photos` }
  const photos: ProductPhoto[] = []
  for (const [i, raw] of input.entries()) {
    const p = (raw ?? {}) as Record<string, unknown>
    const src = typeof p.src === 'string' ? p.src.trim() : ''
    const alt = typeof p.alt === 'string' ? p.alt.trim() : ''
    const credit = typeof p.credit === 'string' ? p.credit.trim() : ''
    let url: URL | null = null
    try { url = new URL(src) } catch { url = null }
    if (!url || url.protocol !== 'https:' || src.length > 600) return { error: `Photo ${i + 1}: use a full https:// link` }
    if (alt.length < 3 || alt.length > 200) return { error: `Photo ${i + 1}: say what the photo shows (3 to 200 characters)` }
    if (credit.length > 120) return { error: `Photo ${i + 1}: keep the credit under 120 characters` }
    if (photos.some(x => x.src === src)) return { error: `Photo ${i + 1} is already in the list` }
    photos.push(credit ? { src, alt, credit } : { src, alt })
  }
  return { photos }
}

const resizable = (src: string) => {
  try { return new URL(src).hostname === 'images.unsplash.com' } catch { return false }
}

/** The photo at about this width: Unsplash resizes on request; other hosts are used as they are */
export function photoSrc(src: string, width: number): string {
  if (!resizable(src)) return src
  const url = new URL(src)
  url.search = ''
  url.searchParams.set('w', String(width))
  url.searchParams.set('q', '70')
  url.searchParams.set('auto', 'format')
  url.searchParams.set('fit', 'crop')
  return url.toString()
}

/** A srcset for resizable photos (null otherwise), so phones fetch small files */
export function photoSrcset(src: string, widths: number[]): string | null {
  if (!resizable(src)) return null
  return widths.map(w => `${photoSrc(src, w)} ${w}w`).join(', ')
}
