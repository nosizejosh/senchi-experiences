/**
 * An occasion's hero media (#113, D95): the photo behind its name at the
 * top of its page, and a short clip that plays only when the guest taps
 * See it move. Both are optional; without a photo the page keeps its drawn
 * postcard. They live in the theme's content (`media` in seeds/themes.json,
 * or the stock heroes in seeds/stock-photos.json until real photos come in,
 * #50). Values are checked here because they end up in src attributes.
 *
 * Shared by the app and the server; tests in tests/unit/themes/theme-media.test.ts.
 */
export interface HeroPhoto { src: string, alt: string, credit?: string }
export interface HeroClip { src: string, seconds: number }
export interface ThemeMedia { photo: HeroPhoto | null, clip: HeroClip | null }

export const NO_MEDIA: ThemeMedia = { photo: null, clip: null }

/** Our own files under /media/, or a full https link */
function safeSrc(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (!s || s.length > 600) return null
  if (/^\/media\/[\w\-./]+$/.test(s) && !s.includes('..')) return s
  try {
    return new URL(s).protocol === 'https:' ? s : null
  }
  catch {
    return null
  }
}

/** The media a theme's content names, with anything unsafe or incomplete left out */
export function cleanThemeMedia(input: unknown): ThemeMedia {
  if (!input || typeof input !== 'object') return NO_MEDIA
  const m = input as Record<string, unknown>
  const p = (m.photo ?? null) as Record<string, unknown> | null
  const src = safeSrc(p?.src)
  const alt = typeof p?.alt === 'string' ? p.alt.trim() : ''
  // A photo needs words for screen readers; a clip needs a photo to start from
  if (!src || alt.length < 3 || alt.length > 200) return NO_MEDIA
  const credit = typeof p?.credit === 'string' && p.credit.trim() ? p.credit.trim().slice(0, 120) : undefined
  const photo: HeroPhoto = credit ? { src, alt, credit } : { src, alt }

  const c = (m.clip ?? null) as Record<string, unknown> | null
  const clipSrc = safeSrc(c?.src)
  const seconds = typeof c?.seconds === 'number' && Number.isFinite(c.seconds) ? Math.round(c.seconds) : 6
  const clip = clipSrc && /\.(mp4|webm)(\?|$)/i.test(clipSrc) && seconds >= 2 && seconds <= 15 ? { src: clipSrc, seconds } : null
  return { photo, clip }
}

export type HeroMode = 'drawn' | 'photo' | 'clip'

/**
 * What the hero shows: the drawn postcard when the guest is light on data or
 * there's no photo; the photo; or the photo with See it move when there's a
 * clip. Quiet occasions never get a clip.
 */
export function heroMode(media: ThemeMedia, opts: { light: boolean, quiet: boolean }): HeroMode {
  if (opts.light || !media.photo) return 'drawn'
  if (media.clip && !opts.quiet) return 'clip'
  return 'photo'
}
