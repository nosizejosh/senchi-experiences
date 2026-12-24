/**
 * Look around before you book (#137, D287): places at a venue a guest can
 * turn round in. Each is one picture by link, as product photos are (#193):
 * a full 360 photo (twice as wide as it's high), a phone's panorama, or an
 * ordinary wide photo. `spread` is how many degrees across it shows, so the
 * page never calls a wide photo a 360 one.
 */
export interface Scene { name: string, src: string, alt: string, credit?: string, spread: number }

export const MAX_SCENES = 6
/** Degrees across, with what to call each in the back office */
export const SCENE_SPREADS = [
  { value: 360, label: 'Full 360 photo' },
  { value: 180, label: 'Phone panorama, half way round' },
  { value: 100, label: 'Wide photo' }
] as const
/** What a guest is told it is */
export const sceneKind = (spread: number) => spread >= 360 ? '360°' : spread >= 180 ? 'Panorama' : 'Wide photo'

/** Checks and tidies scenes from the back office; returns an error in plain words, or the clean list */
export function cleanScenes (input: unknown): { scenes: Scene[] } | { error: string } {
  if (!Array.isArray(input)) return { error: 'Places to look around must be a list' }
  if (input.length > MAX_SCENES) return { error: `Up to ${MAX_SCENES} places to look around` }
  const scenes: Scene[] = []
  for (const [i, raw] of input.entries()) {
    const s = (raw ?? {}) as Record<string, unknown>
    const str = (v: unknown) => typeof v === 'string' ? v.trim() : ''
    const at = `Place ${i + 1}`
    const name = str(s.name)
    const src = str(s.src)
    const alt = str(s.alt)
    const credit = str(s.credit)
    if (name.length < 3 || name.length > 40) return { error: `${at}: name it in 3 to 40 characters` }
    let url: URL | null
    try { url = new URL(src) }
    catch { url = null }
    if (!url || url.protocol !== 'https:' || src.length > 600) return { error: `${at}: use a full https:// link` }
    if (alt.length < 3 || alt.length > 200) return { error: `${at}: say what it shows (3 to 200 characters)` }
    if (credit.length > 120) return { error: `${at}: keep the credit under 120 characters` }
    if (!SCENE_SPREADS.some(k => k.value === s.spread)) return { error: `${at}: choose what kind of photo it is` }
    if (scenes.some(x => x.src === src)) return { error: `${at} is already in the list` }
    scenes.push({ name, src, alt, ...(credit ? { credit } : {}), spread: s.spread as number })
  }
  return { scenes }
}
