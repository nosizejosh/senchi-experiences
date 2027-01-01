import type { CarPaperKind, CountryAreas, FleetChoice, Goes, Sold, VehiclePrice, VehicleType } from '../../shared/utils/fleet'
import type { FleetRules } from '../../shared/utils/fleetRules'

/** A car as the server gives it to its owner and to 82Brands (#1118) */
export interface FleetCarData {
  id: string, type: string, seats: number, make: string, model: string, year: number, colour: string, plate: string, airCon: boolean, bigBags: number, childSeats: number
  photos: string[], price: VehiclePrice | null, offRoad: boolean, cleared: boolean, asked: Sold | null, askedNote: string | null, seenAt: string, goes: Goes
  papers: { id: string, kind: CarPaperKind, expiresOn: string, fileId: string, state: 'waiting' | 'checked' | 'refused', note: string | null, sentAt: string, checkedOn: string | null }[]
}
export interface FleetData {
  canEdit: boolean, today: string, warnDays: number, ownYes: boolean, types: VehicleType[], areas: CountryAreas, area: string | null, limits: FleetRules, needed: CarPaperKind[]
  cars: FleetCarData[], choices: FleetChoice[]
}
export const fleetCarName = (c: Pick<FleetCarData, 'colour' | 'make' | 'model' | 'year'>) => `${c.colour} ${c.make} ${c.model}, ${c.year}`
/** "3 May 2027" */
export const fleetDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** What a list says about one car: why it can't go, or the paper that runs out soon */
export function fleetCarNow(c: FleetCarData, o: Pick<FleetData, 'today' | 'warnDays' | 'needed'>): { words: string, color: 'success' | 'warning' | 'error' | 'neutral' } {
  if (!c.goes.ok) return { words: whyNotWords(c.goes, fleetDay), color: c.goes.why === 'off_road' ? 'neutral' : c.goes.why === 'paper_out' ? 'error' : 'warning' }
  const soonest = o.needed.map(k => c.papers.filter(p => p.kind === k && p.state === 'checked').map(p => p.expiresOn).sort().at(-1)).filter((d): d is string => !!d).sort()[0]
  const soon = new Date(Date.parse(`${o.today}T00:00:00Z`) + o.warnDays * 86_400_000).toISOString().slice(0, 10)
  return soonest && soonest <= soon ? { words: `A paper runs out ${fleetDay(soonest)}`, color: 'warning' } : { words: 'On the road', color: 'success' }
}
