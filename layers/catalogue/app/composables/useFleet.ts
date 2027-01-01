import type { CarPaperKind, CountryAreas, FleetChoice, Goes, Sold, VehiclePrice, VehicleType } from '../../shared/utils/fleet'
import type { ApplicationStatus } from '../../../shared/shared/utils/orgApplication'
import type { FleetRules } from '../../shared/utils/fleetRules'
import type { ListedCar, SheetContext, SheetSave } from '../../shared/utils/fleetSheet'

/** A car as the server gives it to its owner and to 82Brands (#1118) */
export interface FleetCarData {
  id: string, type: string, seats: number, make: string, model: string, year: number, colour: string, plate: string, airCon: boolean, bigBags: number, childSeats: number
  photos: string[], price: VehiclePrice | null, offRoad: boolean, cleared: boolean, asked: Sold | null, askedNote: string | null, seenAt: string, goes: Goes
  papers: { id: string, kind: CarPaperKind, expiresOn: string, fileId: string, state: 'waiting' | 'checked' | 'refused', note: string | null, sentAt: string, checkedOn: string | null }[]
}
export interface FleetData {
  canEdit: boolean, /** …and its papers: an applicant adds them while 82Brands reads (#1120) */ canPaper: boolean, /** Where their application stands, for somebody who isn't a partner yet */ applying: ApplicationStatus | null, today: string, warnDays: number, ownYes: boolean, types: VehicleType[], areas: CountryAreas, area: string | null, limits: FleetRules, needed: CarPaperKind[]
  cars: FleetCarData[], choices: FleetChoice[]
}
/** An owner's cars. What we last had stays when they can't be read again, so nothing typed over them goes; `error` says so (#1119) */
export function useFleetList(slug: Ref<string>, immediate = true) {
  const got = useFetch<FleetData>('/api/org/vehicles', { query: computed(() => ({ slug: slug.value })), immediate })
  const data = shallowRef<FleetData | null>(null)
  watch(got.data, (d) => { if (d) data.value = d }, { immediate: true, flush: 'sync' })
  return got.then(() => ({ data, error: got.error, refresh: () => got.refresh() }))
}
export const fleetCarName = (c: Pick<FleetCarData, 'colour' | 'make' | 'model' | 'year'>) => `${c.colour} ${c.make} ${c.model}, ${c.year}`
/** What a day price leaves unsaid: that the driver is in it */
export const fleetDriving = (p: VehiclePrice | null) => p?.mode === 'day' && p.driver === 'always' ? ', with a driver' : ''
/** "3 May 2027" */
export const fleetDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** What a list says about one car: why it can't go, or the paper that runs out soon */
export function fleetCarNow(c: FleetCarData, o: Pick<FleetData, 'today' | 'warnDays' | 'needed'>): { words: string, color: 'success' | 'warning' | 'error' | 'neutral' } {
  if (!c.goes.ok) return { words: whyNotWords(c.goes, fleetDay), color: c.goes.why === 'off_road' ? 'neutral' : c.goes.why === 'paper_out' ? 'error' : 'warning' }
  const soonest = o.needed.map(k => c.papers.filter(p => p.kind === k && p.state === 'checked').map(p => p.expiresOn).sort().at(-1)).filter((d): d is string => !!d).sort()[0]
  const soon = new Date(Date.parse(`${o.today}T00:00:00Z`) + o.warnDays * 86_400_000).toISOString().slice(0, 10)
  return soonest && soonest <= soon ? { words: `A paper runs out ${fleetDay(soonest)}`, color: 'warning' } : { words: 'On the road', color: 'success' }
}

/** Its owner's cars as a sheet is checked against them: what was last asked for, while it waits, so a save never takes it back (#1119) */
export const fleetListed = (cars: FleetCarData[]): ListedCar[] => cars.map(c => ({ id: c.id, seenAt: c.seenAt, type: c.asked?.type ?? c.type, seats: c.asked?.seats ?? c.seats, make: c.make, model: c.model, year: c.year, colour: c.colour, plate: c.plate, airCon: c.airCon, bigBags: c.bigBags, childSeats: c.childSeats, price: c.asked ? c.asked.price : c.price }))
export const fleetContext = (d: FleetData, o: Partial<Pick<SheetContext, 'typeWords' | 'area' | 'areaSaid' | 'driver' | 'driverAdds' | 'saved'>> = {}): SheetContext => ({ types: d.types, areas: d.areas, limits: d.limits, thisYear: Number(d.today.slice(0, 4)), cars: fleetListed(d.cars), ...o, typeWords: o.typeWords ?? {}, area: o.area ?? d.area ?? '' })
export type SheetSaved = { key: string, ok: true, waits: boolean } | { key: string, ok: false, message: string, problems: { field: string, message: string }[] }
/** Saves rows, each answered by itself, as many at once as the server takes. `failed`: why the rest weren't sent; those before it are saved */
export async function saveFleetRows(slug: string, rows: SheetSave[], reason: string, most: number): Promise<{ rows: SheetSaved[], failed?: string }> {
  const out: SheetSaved[] = []
  for (let i = 0; i < rows.length; i += most) {
    try {
      const { rows: answers } = await $fetch<{ rows: SheetSaved[] }>('/api/org/vehicles/sheet', { method: 'POST', query: { slug }, body: { rows: rows.slice(i, i + most), ...(reason.trim() ? { reason: reason.trim() } : {}) } })
      out.push(...answers)
    }
    catch (e) { return { rows: out, failed: asApiError(e)?.data?.statusMessage ?? 'We couldn\'t reach the site. Check the list, then save again.' } }
  }
  return { rows: out }
}
/** "8 cars saved", and what waits */
export function fleetSavedWords(rows: SheetSaved[]): { title: string, description?: string } {
  const [ok, waits] = [rows.filter(r => r.ok).length, rows.filter(r => r.ok && r.waits).length]
  return { title: ok === 1 ? '1 car saved' : `${ok} cars saved`, ...(waits ? { description: waits === 1 ? 'One change waits for 82Brands. That car stays as it was until then.' : `${waits} changes wait for 82Brands. Those cars stay as they were until then.` } : {}) }
}
