/**
 * The platform's mark (#870, D355): people seen from above, with room for one
 * more, and you arriving as the exclamation. Drawn on a 512 grid. The header
 * (SiteWordmark), the logo files in layers/themes/design/logo and the app
 * icons (scripts/brand-icons.mjs) are all made from these numbers, so there is
 * one drawing. A new brand means new numbers here, besides its two settings.
 *
 * - `full`: five people. From 40 pixels up.
 * - `small`: four people, heavier, for the header, the favicon and other small places.
 * - `calm`: the exclamation has sat down: six people, one colour. Quiet
 *   occasions (funerals), receipts and quotes.
 */
const mid = 256
const at = (r: number, deg: number) => {
  const a = deg * Math.PI / 180
  return [mid + r * Math.sin(a), mid - r * Math.cos(a)] as const
}
const n = (v: number) => String(Math.round(v * 10) / 10)

interface Person { /** How far the head is from the middle */ from: number, head: number, /** The shoulders' arc */ arms: number, stroke: number, spread: number }

const circle = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`

/** Everyone's heads (filled) and shoulders (stroked), as two paths */
function people(places: number[], p: Person, dy: number) {
  let heads = ''
  let shoulders = ''
  for (const deg of places) {
    const [x, y] = at(p.from, deg)
    const end = (off: number) => {
      const a = (deg + off) * Math.PI / 180
      return `${n(x + p.arms * Math.sin(a))} ${n(y + dy - p.arms * Math.cos(a))}`
    }
    heads += circle(x, y + dy, p.head)
    shoulders += `M${end(-p.spread)}A${p.arms} ${p.arms} 0 0 1 ${end(p.spread)}`
  }
  return { heads, shoulders, stroke: p.stroke }
}

/** A tapered stem over a dot */
function bang(dot: number, dotY: number, top: number, bottom: number, narrow: number, wide: number, dy: number) {
  const y = (v: number) => n(v + dy)
  return `${circle(mid, dotY + dy, dot)}M${mid - narrow} ${y(bottom - narrow)}L${mid - wide} ${y(top + wide)}A${wide} ${wide} 0 0 1 ${mid + wide} ${y(top + wide)}L${mid + narrow} ${y(bottom - narrow)}A${narrow} ${narrow} 0 0 1 ${mid - narrow} ${y(bottom - narrow)}Z`
}

export interface BrandMark { heads: string, shoulders: string, stroke: number, bang: string }

export const BRAND_MARK: Record<'full' | 'small' | 'calm', BrandMark> = {
  full: { ...people([78, 129, 180, 231, 282], { from: 142, head: 37, arms: 66, stroke: 30, spread: 60 }, -16), bang: bang(46, 262, 48, 192, 19, 47, -16) },
  small: { ...people([75, 145, 215, 285], { from: 144, head: 42, arms: 76, stroke: 34, spread: 62 }, -26), bang: bang(48, 262, 48, 188, 20, 50, -26) },
  calm: { ...people([0, 60, 120, 180, 240, 300], { from: 142, head: 37, arms: 66, stroke: 30, spread: 54 }, 0), bang: '' }
}

/** What to show of the 512 grid when the mark stands alone, without an icon's ground */
export const MARK_BOX = '24 18 464 464'

/** The exclamation beside the name, on its own small grid */
export const NAME_BANG = { box: '0 0 88 262', path: `M26 148L0 44A44 44 0 0 1 88 44L62 148A18 18 0 0 1 26 148Z${'M2 216a42 42 0 1 0 84 0a42 42 0 1 0 -84 0Z'}` }
