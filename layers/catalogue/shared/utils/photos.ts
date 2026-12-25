/**
 * Product photos (#193). Each has an address, alt text (what the photo shows,
 * for screen readers) and an optional credit. The first is the cover. The
 * address is an https link the host pasted, or one of ours: a photo a partner
 * uploaded, drawn again by the server (#744, D324). Stock photos stand in for
 * testing until real ones are there (#50); the database is truncated before
 * go-live.
 */
export interface ProductPhoto { src: string, alt: string, credit?: string }

export const MAX_PHOTOS = 6

/** The widths an uploaded photo is kept at: a card, a page on a mid-range phone, a page on a sharp one or a laptop, and full screen */
export const OWN_PHOTO_WIDTHS = [480, 750, 1080, 1600] as const
const OWN_PHOTO = /^\/api\/photos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(\d+)\.webp$/
/** An uploaded photo's id from its address on this site; null for a link to anywhere else */
export const ownPhotoId = (src: string): string | null => OWN_PHOTO.exec(src)?.[1] ?? null
const ownPhotoAt = (id: string, width: number) => `/api/photos/${id}/${OWN_PHOTO_WIDTHS.find(w => w >= width) ?? OWN_PHOTO_WIDTHS.at(-1)}.webp`
/** The address a listing and a product keep for an uploaded photo: the largest */
export const ownPhotoAddress = (id: string) => ownPhotoAt(id, Infinity)
/** A photo's address as someone outside the site needs it: one on this site with the site in front, a link as it is */
export const photoAbsolute = (src: string, origin: string) => src.startsWith('/') ? `${origin.replace(/\/+$/, '')}${src}` : src

/**
 * Checks and tidies photos from the back office; returns an error in plain
 * words, or the clean list. `had` are the addresses it may keep though they
 * are no https link: the uploaded photos already on it. Any other address of
 * ours is refused, so nobody can put another partner's photo on a product.
 */
export function cleanPhotos(input: unknown, had: Iterable<string> = []): { photos: ProductPhoto[] } | { error: string } {
  if (!Array.isArray(input)) return { error: 'Photos must be a list' }
  if (input.length > MAX_PHOTOS) return { error: `Up to ${MAX_PHOTOS} photos` }
  const kept = new Set(had)
  const photos: ProductPhoto[] = []
  for (const [i, raw] of input.entries()) {
    const p = (raw ?? {}) as Record<string, unknown>
    const src = typeof p.src === 'string' ? p.src.trim() : ''
    const alt = typeof p.alt === 'string' ? p.alt.trim() : ''
    const credit = typeof p.credit === 'string' ? p.credit.trim() : ''
    let url: URL | null
    try { url = new URL(src) } catch { url = null }
    if (!(ownPhotoId(src) && kept.has(src)) && (!url || url.protocol !== 'https:' || src.length > 600)) return { error: `Photo ${i + 1}: use a full https:// link` }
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

/** The photo at about this width: ours is kept at a few, Unsplash resizes on request, other hosts are used as they are */
export function photoSrc(src: string, width: number): string {
  const own = ownPhotoId(src)
  if (own) return ownPhotoAt(own, width)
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
  const own = ownPhotoId(src)
  if (own) return OWN_PHOTO_WIDTHS.map(w => `${ownPhotoAt(own, w)} ${w}w`).join(', ')
  if (!resizable(src)) return null
  return widths.map(w => `${photoSrc(src, w)} ${w}w`).join(', ')
}
