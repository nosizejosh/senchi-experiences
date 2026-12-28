/**
 * Checks on a product's photos (#193, #744), for the back office and the
 * server. Kept apart from `photos.ts`, which every guest page with a photo
 * downloads (#1166).
 */
import { MAX_PHOTOS, ownPhotoId, type ProductPhoto } from './photos'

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
