/**
 * Who is coming to a stay (#827, D352): adults, children and a cot, as words,
 * as the address and as what the host is told (D354). Apart from
 * `stayNights.ts` because the planner needs only this.
 */
/** The most people the door asks for; larger groups go to the planner or a person */
export const STAY_GUESTS_MOST = 10

export interface StayWho { adults: number, children: number, cot: boolean }
export const guestsOf = (w: Pick<StayWho, 'adults' | 'children'>) => w.adults + w.children

/**
 * How many too young for a stay for adults only (#866, D375): the children, or a baby where only a cot was asked for.
 * A baby in a cot takes no bed, so it isn't in `guestsOf()`
 */
export const littleOnes = (w: Pick<StayWho, 'children' | 'cot'>) => w.children || (w.cot ? 1 : 0)

/** "2 guests", or "2 adults, 1 child and a cot" once it isn't only adults */
export function whoWords(w: StayWho): string {
  if (!w.children && !w.cot) return `${w.adults} ${w.adults === 1 ? 'guest' : 'guests'}`
  const adults = `${w.adults} ${w.adults === 1 ? 'adult' : 'adults'}`
  const children = w.children ? `${w.children} ${w.children === 1 ? 'child' : 'children'}` : null
  return children && w.cot ? `${adults}, ${children} and a cot` : `${adults}${children ? `, ${children}` : ' and a cot'}`
}

/** What the guest asks their host for, in the words the host reads on the booking (D354) */
export function whoWishes(w: Pick<StayWho, 'children' | 'cot'>): string[] {
  return [w.children ? `Travelling with ${w.children} ${w.children === 1 ? 'child' : 'children'}` : null, w.cot ? 'A cot, please' : null].filter((x): x is string => !!x)
}

/** How many children (or a baby, for a cot) a plan's wishes say are coming: `whoWishes()` read back, so a wish taken off the plan takes them off too (#866) */
export const childrenIn = (wishes: string[]): number => Math.max(wishes.some(w => w.trim() === 'A cot, please') ? 1 : 0, ...wishes.map(w => Number(/^Travelling with (\d{1,2}) child(?:ren)?$/.exec(w.trim())?.[1] ?? 0)))

/** Who, from an address: `guests` is everyone (up to `most`), `children` how many of them; anything odd falls back */
export function whoFrom(q: { guests?: unknown, children?: unknown, cot?: unknown }, most = STAY_GUESTS_MOST): StayWho {
  const int = (v: unknown, lo: number, hi: number, d: number) => typeof v === 'string' && /^\d{1,2}$/.test(v) && Number(v) >= lo && Number(v) <= hi ? Number(v) : d
  const all = int(q.guests, 1, most, 2)
  const children = int(q.children, 0, all - 1, 0)
  return { adults: all - children, children, cot: q.cot === '1' }
}
export const whoQuery = (w: StayWho): Record<string, string> => ({ guests: String(guestsOf(w)), ...(w.children ? { children: String(w.children) } : {}), ...(w.cot ? { cot: '1' } : {}) })

/** A plan's children and cot for its address, `whoWishes()` read back: the app on an iPhone starts from the address alone (#980) */
export function wishesQuery(wishes: string[]): string {
  const children = wishes.map(w => /^Travelling with (\d{1,2}) child(?:ren)?$/.exec(w.trim())?.[1]).find(Boolean)
  return `${children ? `&children=${children}` : ''}${wishes.some(w => w.trim() === 'A cot, please') ? '&cot=1' : ''}`
}
