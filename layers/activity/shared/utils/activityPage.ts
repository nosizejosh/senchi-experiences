import { ACTIVITY_KIND_WORDS, activityWords, changedFieldWords, timelineDetails, type TimelineEntry } from './activityWords'
import type { ActivityKind, ActivityOutcome } from './activity'

/** Settings → Activity (#991, D403): its filters, checked, and a line as the page and the CSV say it. Pure, so both sides and a unit test read the same */

export interface ActivityLine {
  id: string
  at: string
  kind: ActivityKind
  action: string
  outcome: ActivityOutcome
  /** Whose words it is said in: a business that is both reads its own bookings as the host and its answers as the partner */
  as: 'host' | 'partner'
  /** Null: the site itself */
  by: string | null
  details: Record<string, unknown> | null
  change: TimelineEntry['change']
  /** What it was about: a booking's code, a product's or partner's name, a payout, a person in the team */
  about: string[]
  /** The booking's own page, for the host */
  booking: string | null
}

export interface ActivityGroup { key: string, label: string, kinds: ActivityKind[], /** Actions that belong here whatever their kind */ also?: RegExp, /** Actions of those kinds that don't */ not?: RegExp }
const SUPPLIED = /^(listing|schedule)\./
const HOST_GROUPS: ActivityGroup[] = [
  // A cancellation is kept as money, for what it kept or gave back, and is about the booking all the same (#1035)
  { key: 'booking', label: 'Bookings', kinds: ['booking'], also: /^booking\.(cancelled|in_stay_cancelled)$/ },
  { key: 'money', label: 'Money', kinds: ['money'] },
  { key: 'partner', label: 'Partners', kinds: ['partner'] },
  { key: 'message', label: 'Messages', kinds: ['message'] },
  { key: 'product', label: 'Products', kinds: ['product'] },
  { key: 'team', label: 'Settings and team', kinds: ['settings', 'team'] },
  { key: 'access', label: 'Who looked', kinds: ['access'] }
]
const PARTNER_GROUPS: ActivityGroup[] = [
  { key: 'booking', label: 'Bookings', kinds: ['booking', 'partner', 'message'], not: SUPPLIED },
  { key: 'money', label: 'Payouts', kinds: ['money'] },
  { key: 'product', label: 'Products', kinds: ['product'], also: SUPPLIED },
  { key: 'team', label: 'Settings and team', kinds: ['settings', 'team'] },
  { key: 'access', label: 'Who looked', kinds: ['access'] }
]
export const activityGroups = (as: 'host' | 'partner') => as === 'host' ? HOST_GROUPS : PARTNER_GROUPS

/** Who, besides a person by id: a partner, or the host for a partner's page; 82Brands' staff; a guest or their assistant; the site itself */
export const ACTIVITY_WHO = ['other', 'platform', 'guest', 'site'] as const
export const activityWhoOptions = (as: 'host' | 'partner', both: boolean, platform: string | null) => [
  { value: 'other', label: both ? 'Partners and hosts' : as === 'host' ? 'Partners' : 'The host' }, ...(platform ? [{ value: 'platform', label: platform }] : []), { value: 'guest', label: 'Guests' }, { value: 'site', label: 'The site' }
]

const DAY = /^\d{4}-\d{2}-\d{2}$/
export const isActivityDay = (v: string) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v
/** The first moment after a day, by Ghana's clock (GMT all year) */
export const dayAfter = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString()

export function activityLine(e: Pick<ActivityLine, 'action' | 'details' | 'change'> & { as?: ActivityLine['as'] }, words: { cedis: (pesewas: number) => string, status: Record<string, { label: string }> }): { what: string, more: string } {
  // The amount too: a table has no column of its own for it. Ids, and what About already says, are left out
  const { amountPesewas, product: _p, booking: _b, swap: _s, reference, error: _e, role, roleBefore, items, ...rest } = e.details ?? {}
  const details = timelineDetails({ ...rest, ...(typeof reference === 'string' ? { reference } : {}) }, words)
  return {
    what: activityWords(e.action, words.status, e.as),
    more: [
      typeof amountPesewas === 'number' ? words.cedis(amountPesewas) : '',
      role && roleBefore ? `${roleBefore} → ${role}` : role ? `as ${role}` : '',
      e.action === 'activity.exported' && items != null ? `${items} ${items === 1 ? 'line' : 'lines'}` : items != null ? `items: ${items}` : '',
      changedFieldWords(e.change, words.cedis),
      details
    ].filter(Boolean).join(' · ')
  }
}

export const OUTCOME_WORDS: Partial<Record<ActivityOutcome, string>> = { failure: 'Failed', pending: 'On its way', held: 'Held, not sent' }
export const activityKindLabel = (k: ActivityKind) => ACTIVITY_KIND_WORDS[k].label
