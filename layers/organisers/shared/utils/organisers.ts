/**
 * Tour organisers (#892, D415 to D417): what the pages and the server agree
 * on. Pure, so every rule is unit-tested in one place.
 */

/** Who an organiser takes out, as they pick it on the application and as their page says it */
export const ORGANISER_GROUPS = [
  { key: 'alumni', label: 'Old students' },
  { key: 'church', label: 'Church groups' },
  { key: 'diaspora', label: 'Families visiting home' },
  { key: 'offices', label: 'Offices' },
  { key: 'schools', label: 'Schools' },
  { key: 'friends', label: 'Friends' }
] as const
export type OrganiserGroup = typeof ORGANISER_GROUPS[number]['key']
export const organiserGroupWords = (keys: string[]) => ORGANISER_GROUPS.filter(g => keys.includes(g.key)).map(g => g.label)

/** The organiser agreement someone agreed to when they applied: new words mean a new version */
export const ORGANISER_AGREEMENT = 'organiser-2026-12-27'

export const ORGANISER_LINE_MAX = 160
/** A photo as it arrives: the page draws it smaller before it is sent */
export const ORGANISER_PHOTO_MAX_BYTES = 5 * 1024 * 1024

/** Where their photo is stored, which removing an applicant (#729) deletes */
export const organiserPhotoPath = (orgId: string, photoId: string | null) => photoId ? `organisers/${orgId}/${photoId}.webp` : null

/** The line on their page: plain words, so it can't send people off the site. False when it holds a link, an address or a phone number */
export function organiserLine(raw: unknown): string | null | false {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return null
  if (s.length > ORGANISER_LINE_MAX || /[<>@]|:\/\/|\bwww\.|\b[a-z0-9-]+\.(com|net|org|io|gh|co|info|biz|xyz|link|site|me)\b/i.test(s) || /(?:\d[\s\-.()]*){7}/.test(s)) return false
  return s
}

export interface OrganiserAnswers {
  name: string | null
  photo: boolean
  line: string | null
  takes: string[]
  phone: string | null
  licence: 'have' | 'applied' | 'none' | null
}
/** What is still missing, in the form's order; empty when it can be sent */
export function organiserMissing(a: OrganiserAnswers): { field: keyof OrganiserAnswers, message: string }[] {
  const out: { field: keyof OrganiserAnswers, message: string }[] = []
  if ((a.name?.trim().length ?? 0) < 2) out.push({ field: 'name', message: 'Say what people should call you.' })
  if (!a.photo) out.push({ field: 'photo', message: 'Add a photo of you.' })
  if ((a.line?.trim().length ?? 0) < 10) out.push({ field: 'line', message: 'Say what you do, in a line of at least 10 letters.' })
  if (!a.takes.length) out.push({ field: 'takes', message: 'Pick who you take out.' })
  if (!a.phone || !/^\+?\d{9,15}$/.test(a.phone.replace(/[\s().-]/g, ''))) out.push({ field: 'phone', message: 'Give a phone number I can ring.' })
  if (!a.licence) out.push({ field: 'licence', message: 'Say whether you hold a licence.' })
  return out
}

/** Their page's address from the name they give, before one that is taken moves on to -2 */
export const organiserSlug = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '')

/* ----- A trip open to join (D416) ----- */

export type OpenState = 'open' | 'full' | 'closed' | 'booked' | 'paused'
export interface OpenFacts {
  /** The organiser is approved, not paused, and organisers are on */
  live: boolean
  /** The organiser's own switch for this trip */
  now: boolean
  places: number | null
  until: string | null
  /** People on the list */
  named: number
  /** A booking stands for it, held or asked for included */
  booked: boolean
  firstDay: string
}
/** Whether someone new can join today (Ghana time, YYYY-MM-DD), and why not */
export function openState(f: OpenFacts, today: string): OpenState {
  if (f.booked) return 'booked'
  if (!f.live) return 'paused'
  if (!f.now || !f.places || !f.until || today > f.until || today > f.firstDay) return 'closed'
  return f.named >= f.places ? 'full' : 'open'
}

/** The last day to join a new trip starts with: some days before, never past nor after the trip */
export function closesOn(firstDay: string, daysBefore: number, today: string): string {
  const d = new Date(Date.parse(`${firstDay}T00:00:00Z`))
  d.setUTCDate(d.getUTCDate() - daysBefore)
  const day = d.toISOString().slice(0, 10)
  return day < today ? (today < firstDay ? today : firstDay) : day
}

/** A last day to join keeps its distance when the trip moves: never past, never after the trip */
export function movedUntil(until: string, from: string, to: string, today: string): string {
  const days = Math.round((Date.parse(`${from}T00:00:00Z`) - Date.parse(`${until}T00:00:00Z`)) / 86_400_000)
  return closesOn(to, Math.max(0, days), today)
}

/** Why a trip can't be opened with these, or null */
export function openProblem(o: { places: number, until: string }, f: { named: number, firstDay: string, max: number }, today: string): string | null {
  if (!Number.isInteger(o.places) || o.places < Math.max(1, f.named)) return f.named > 1 ? `${f.named} people are in already, so it needs at least ${f.named} places.` : 'Give it at least 1 place.'
  if (o.places > Math.max(f.max, f.named)) return `A trip takes ${f.max} people at most.`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.until) || o.until < today) return 'Pick a last day to join from today on.'
  if (o.until > f.firstDay) return 'Pick a last day to join that is before the trip.'
  return null
}

/** Why these people don't fit, or null: named after the places left, so nobody is told a number that is wrong */
export const placesProblem = (asked: number, left: number) => asked <= left ? null : left < 1 ? 'The last place went just now.' : left === 1 ? 'Only 1 place is left.' : `Only ${left} places are left.`

/** The bus on the join page: 4 seats a row, taken first, then the ones being asked for. A picture of how full it is, never a seat plan */
export function busSeats(places: number, taken: number, mine: number): Array<'taken' | 'mine' | 'free'> {
  return Array.from({ length: places }, (_, i) => i < taken ? 'taken' : i < taken + mine ? 'mine' : 'free')
}
/** Countries that drive on the left, so the driver sits on the right (ISO 3166). Everywhere else, Ghana included, the wheel is on the left */
const DRIVES_LEFT = new Set(['GB', 'IE', 'KE', 'UG', 'TZ', 'ZA', 'ZW', 'ZM', 'MW', 'BW', 'NA', 'LS', 'SZ', 'MZ', 'MU', 'SC', 'JM', 'TT', 'BB', 'BS', 'IN', 'AU', 'NZ', 'JP'])
export const wheelSide = (country: string | null | undefined): 'left' | 'right' => DRIVES_LEFT.has(String(country ?? '').toUpperCase()) ? 'right' : 'left'

/** The flag on an approved organiser's own phone: the planner reads it to offer their larger groups (D418). It opens nothing: the server decides what is priced and booked */
export const ORGANISER_FLAG = 'senchi:organiser'
