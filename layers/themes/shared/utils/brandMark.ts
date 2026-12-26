/**
 * The platform's mark (#917, D385): "Go!" in one shape. The G, a location pin
 * leaning over it as the exclamation, and the dot where the pin lands: show up,
 * and go. Drawn on a 512 grid. The header (SiteWordmark), the logo files in
 * layers/themes/design/logo and the app icons (scripts/brand-icons.mjs) are all
 * made from these numbers, so there is one drawing. A new brand means new
 * numbers here, besides its two settings.
 *
 * - `full`: from 40 pixels up.
 * - `small`: heavier, with a wider hole in the pin, for the header, the favicon
 *   and other small places.
 * - `calm`: the G alone, one colour. Quiet occasions (funerals), receipts and quotes.
 */
const n = (v: number) => String(Math.round(v * 10) / 10)

interface Letter { x: number, y: number, outer: number, inner: number, /** Where the top ends, in degrees from noon */ open: number, /** The bar's left end and its thickness */ bar: number, thick: number }
interface Pin { /** The dot's middle and radius */ x: number, y: number, dot: number, /** From the dot's middle to the pin's tip and to its head's middle */ tip: number, head: number, round: number, hole: number, /** Degrees it leans to the right */ lean: number }

/** The G: true circles, so its right side runs straight into the bar */
function letter({ x, y, outer, inner, open, bar, thick }: Letter) {
  const at = (r: number) => `${n(x + r * Math.sin(open * Math.PI / 180))} ${n(y - r * Math.cos(open * Math.PI / 180))}`
  return `M${at(outer)}A${outer} ${outer} 0 1 0 ${n(x + outer)} ${n(y)}H${n(bar)}V${n(y + thick)}H${n(x + Math.sqrt(inner ** 2 - thick ** 2))}A${inner} ${inner} 0 1 1 ${at(inner)}Z`
}

const circle = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`

/** A location pin standing over the dot. Its hole turns the other way, so it stays open in any fill rule */
function pin({ x, y, tip, head, round, hole, lean }: Pin) {
  const a = lean * Math.PI / 180
  /** `side` across the pin, `up` from the dot's middle along it */
  const p = (side: number, up: number) => [x + side * Math.cos(a) + up * Math.sin(a), y + side * Math.sin(a) - up * Math.cos(a)] as const
  const s = (side: number, up: number) => p(side, up).map(n).join(' ')
  const body = `M${s(0, tip)}C${s(-round * 0.36, tip + (head - tip) * 0.36)} ${s(-round, head - round * 0.74)} ${s(-round, head)}A${round} ${round} 0 1 1 ${s(round, head)}C${s(round, head - round * 0.74)} ${s(round * 0.36, tip + (head - tip) * 0.36)} ${s(0, tip)}Z`
  const [hx, hy] = p(0, head)
  return `${body}M${n(hx - hole)} ${n(hy)}a${hole} ${hole} 0 1 0 ${2 * hole} 0a${hole} ${hole} 0 1 0 ${-2 * hole} 0Z`
}

export interface BrandMark { letter: string, pin: string, dot: string }

const draw = (l: Letter, p: Pin): BrandMark => ({ letter: letter(l), pin: pin(p), dot: circle(p.x, p.y, p.dot) })

export const BRAND_MARK: Record<'full' | 'small' | 'calm', BrandMark> = {
  full: draw({ x: 216, y: 343, outer: 136, inner: 80, open: 13, bar: 228, thick: 54 }, { x: 328, y: 269, dot: 45, tip: 60, head: 182, round: 60, hole: 26, lean: 14 }),
  small: draw({ x: 212, y: 343, outer: 138, inner: 74, open: 6, bar: 222, thick: 60 }, { x: 332, y: 263, dot: 52, tip: 72, head: 180, round: 62, hole: 29, lean: 14 }),
  calm: { letter: letter({ x: 256, y: 256, outer: 168, inner: 99, open: 13, bar: 271, thick: 67 }), pin: '', dot: '' }
}

/** What to show of the 512 grid when the mark stands alone, without an icon's ground */
export const MARK_BOX = '68 24 376 464'
