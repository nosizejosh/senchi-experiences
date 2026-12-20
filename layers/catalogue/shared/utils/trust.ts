/**
 * The trust layer (#136, D166, D167; Phase 0 slice #194): what a guest can
 * trust about the partner behind a stop, worked out on the server from the
 * checks the host keeps (`partner_check`) and the day the host tried it.
 * Only what is on file and still in date is said; every sentence a guest
 * reads comes from CHECK_KINDS, never typed by staff.
 */
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { formatDate } from './intlFormat'

export const CHECK_KIND_KEYS = ['gta_licence', 'boat_registration', 'life_jackets', 'insurance', 'vehicle_roadworthy', 'food_hygiene'] as const
export type CheckKind = typeof CHECK_KIND_KEYS[number]

export interface CheckKindInfo {
  /** In the back office */
  label: string
  /** On the experience and partner pages; the guide speaks as "I" */
  line: string
  /** On a ticket: two or three words */
  badge: string
  /** A document must be attached (a licence, a certificate); a check the host did needs none */
  needsFile: boolean
  /** Who issues it, for JSON-LD (a credential only when there is an issuer) */
  issuer?: string
  /** A licence in the sense of D7: water and tour products need one of these */
  licence?: boolean
  /** The stop is on the water or the road (for the safety note) */
  setting?: 'water' | 'road'
}

/** Ghana's issuers (checked 16 Dec 2026): GTA licenses tour operators, GMA registers boats and enforces life jackets on inland waters, DVLA certifies roadworthiness. A food hygiene certificate can come from the FDA or a district, so it names no issuer */
export const CHECK_KINDS: Record<CheckKind, CheckKindInfo> = {
  gta_licence: { label: 'Ghana Tourism Authority licence', line: 'Licensed by the Ghana Tourism Authority', badge: 'GTA-licensed', needsFile: true, issuer: 'Ghana Tourism Authority', licence: true },
  boat_registration: { label: 'Boat registration (Ghana Maritime Authority)', line: 'Boat registered with the Ghana Maritime Authority', badge: 'Registered boat', needsFile: true, issuer: 'Ghana Maritime Authority', licence: true, setting: 'water' },
  life_jackets: { label: 'Life jackets for everyone on board (checked in person)', line: 'Life jackets for everyone on board, checked in person', badge: 'Life jackets for all', needsFile: false, setting: 'water' },
  insurance: { label: 'Public liability insurance', line: 'Insured (public liability)', badge: 'Insured', needsFile: true },
  vehicle_roadworthy: { label: 'Vehicle roadworthy certificate (DVLA)', line: 'Vehicle roadworthy, with a DVLA certificate', badge: 'Roadworthy vehicle', needsFile: true, issuer: 'Driver and Vehicle Licensing Authority', setting: 'road' },
  food_hygiene: { label: 'Food hygiene certificate', line: 'Food hygiene certificate', badge: 'Food hygiene', needsFile: true }
}

export const isCheckKind = (k: string): k is CheckKind => (CHECK_KIND_KEYS as readonly string[]).includes(k)

/** A check runs out "soon" this many days before its last day (D167): System → Reminders, 30 by default (#660, D274) */
const WARN_DAYS = REMINDER_RULES.defaults.checkWarnDays

export type CheckStatus = 'valid' | 'expiring' | 'expired' | 'missing'

/** One kept check, as the server reads it: not archived */
export interface KeptCheck { kind: string, expiresOn: string }

/** The latest expiry on file for each kind (a renewal is a new record; the newest date wins) */
export function latestByKind(checks: KeptCheck[]): Map<CheckKind, string> {
  const out = new Map<CheckKind, string>()
  for (const c of checks) {
    if (!isCheckKind(c.kind)) continue
    const had = out.get(c.kind)
    if (!had || c.expiresOn > had) out.set(c.kind, c.expiresOn)
  }
  return out
}

const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** valid through its expiry day; expiring within `warnDays` (System → Reminders); expired after; missing with none */
export function checkStatus(expiresOn: string | null | undefined, today: string, warnDays = WARN_DAYS): CheckStatus {
  if (!expiresOn) return 'missing'
  if (expiresOn < today) return 'expired'
  if (expiresOn <= plusDays(today, warnDays)) return 'expiring'
  return 'valid'
}

/** In date today (an expiring check still counts) */
export const inDate = (s: CheckStatus) => s === 'valid' || s === 'expiring'

/**
 * Why a product's required checks stop it selling (D166): one sentence per
 * kind that is missing or out of date. Also D7: a water or tour product
 * must require insurance and a licence (GTA or boat registration).
 */
export function checkBlockers(p: { needsLicence: boolean, requiredChecks: string[] }, kept: KeptCheck[], today: string): string[] {
  const out: string[] = []
  const required = p.requiredChecks.filter(isCheckKind)
  if (p.needsLicence && (!required.includes('insurance') || !required.some(k => CHECK_KINDS[k].licence))) {
    out.push('A water or tour product must require insurance and a licence (GTA licence or boat registration)')
  }
  const latest = latestByKind(kept)
  for (const k of required) {
    const until = latest.get(k)
    const s = checkStatus(until, today)
    if (s === 'missing') out.push(`Not on file for this partner: ${CHECK_KINDS[k].label}`)
    if (s === 'expired') out.push(`Ran out on ${until}: ${CHECK_KINDS[k].label}`)
  }
  return out
}

/**
 * D7 for a host's own product: water and tour products are run by licensed
 * partners (the brief: never run anything on the water ourselves), so one of
 * the host's own can't be one; it goes under the partner who runs it.
 */
export function ownProductProblems(p: { needsLicence: boolean }): string[] {
  return p.needsLicence ? ['Water and tour products are run by licensed partners: add it under the partner who runs it'] : []
}

export interface TrustInput {
  /** The day the host tried it in person (a publishing check), YYYY-MM-DD */
  testedOn: string | null
  needsLicence: boolean
  requiredChecks: string[]
  /** The partner's checks kept by this product's host, not archived */
  checks: KeptCheck[]
  /** Product kind and partner type, for the safety note */
  kind?: string | null
  partnerType?: string | null
}

export interface TrustCheck { kind: CheckKind, line: string, badge: string, until: string, issuer: string | null }

export interface TrustFacts {
  /** The day the host tried it, YYYY-MM-DD (the product's tested_on) */
  triedOn: string | null
  /** Month the host tried it, YYYY-MM (#194; v1 keeps it) */
  triedIn: string | null
  /** Every check in date, required ones first, in CHECK_KINDS order */
  checks: TrustCheck[]
  /** valid: a licence in date; expired: the required licence has run out; null: none needed or none on file (v1 field) */
  licence: 'valid' | 'expired' | null
  licenceUntil: string | null
  insuranceUntil: string | null
  /** A short safety note before the stop: on the water or on the road */
  safety: 'water' | 'road' | null
}

export function trustFacts(p: TrustInput, today: string): TrustFacts {
  const latest = latestByKind(p.checks)
  const required = new Set(p.requiredChecks.filter(isCheckKind))
  const checks: TrustCheck[] = CHECK_KIND_KEYS
    .filter(k => latest.has(k) && inDate(checkStatus(latest.get(k), today)))
    .sort((a, b) => Number(required.has(b)) - Number(required.has(a)))
    .map(k => ({ kind: k, line: CHECK_KINDS[k].line, badge: CHECK_KINDS[k].badge, until: latest.get(k)!, issuer: CHECK_KINDS[k].issuer ?? null }))
  // v1's licence fields (#194), from the required licence (D7): only for products that need one
  const requiredLicences = [...required].filter(k => CHECK_KINDS[k].licence)
  const licenceIn = checks.find(c => requiredLicences.includes(c.kind))
  let licence: TrustFacts['licence'] = null
  if (p.needsLicence && requiredLicences.length) {
    licence = requiredLicences.every(k => inDate(checkStatus(latest.get(k), today))) ? 'valid' : requiredLicences.some(k => checkStatus(latest.get(k), today) === 'expired') ? 'expired' : null
  }
  const ins = checks.find(c => c.kind === 'insurance')
  const settings = new Set([...required].map(k => CHECK_KINDS[k].setting).filter(Boolean))
  const water = settings.has('water') || p.partnerType === 'cruise'
  const road = !water && (settings.has('road') || p.kind === 'transfer' || p.partnerType === 'driver')
  return {
    triedOn: p.testedOn,
    triedIn: p.testedOn ? p.testedOn.slice(0, 7) : null,
    checks,
    licence,
    licenceUntil: licence === 'valid' ? licenceIn?.until ?? null : null,
    insuranceUntil: ins?.until ?? null,
    safety: water ? 'water' : road ? 'road' : null
  }
}

/** The ticket's badges: up to three, the day tried last ("Tried 12 Jan") */
export function ticketBadges(t: Pick<TrustFacts, 'checks' | 'triedOn'>): string[] {
  const out = t.checks.slice(0, t.triedOn ? 2 : 3).map(c => c.badge)
  if (t.triedOn) out.push(`Tried ${formatDate(new Date(`${t.triedOn}T00:00:00Z`), { day: 'numeric', month: 'short', timeZone: 'UTC' })}`)
  return out
}

/** The safety note shown before a water or road stop (D166): advice, never a claim about the partner */
export const SAFETY_NOTES: Record<'water' | 'road', string> = {
  water: 'Wear a life jacket the whole time on the water, children too: Ghana\'s rules on the Volta ask it of everyone on board. Tell me before the day if anyone in your group can\'t swim.',
  road: 'Keep your seat belt on for the whole drive, and ask the driver to stop if you need a break.'
}

/** "November 2026" from YYYY-MM or YYYY-MM-DD */
export function monthYear(iso: string): string {
  return formatDate(new Date(`${iso.slice(0, 7)}-01T00:00:00Z`), { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** "12 January 2027" from YYYY-MM-DD */
export function dayMonthYear(iso: string): string {
  return formatDate(new Date(`${iso}T00:00:00Z`), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** What each kind of partner does, in guests' words */
export const PARTNER_TYPE_LABEL: Record<string, string> = { cruise: 'Boat cruises', restaurant: 'Restaurant', resort: 'Resort', lodge: 'Lodge', driver: 'Transport', cook: 'Private cook', other: 'Partner' }
