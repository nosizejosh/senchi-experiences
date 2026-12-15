/**
 * Telling someone when a Today item turns red (#397, D129), until WhatsApp
 * alerts exist (#43). Pure and unit-tested (tests/unit/booking/late-alerts.test.ts).
 * Booking codes and what is late only: never a guest's name, phone or email,
 * so an item's `detail` (which names the guest) is never used here.
 */
import type { Today, TodayItem } from './staff'

export type LateKind = 'partner' | 'quote_request' | 'quote' | 'balance'

export interface LateAlert {
  kind: LateKind
  /** One per thing that went late: the same item never raises twice */
  key: string
  code: string
  /** What is late, from the item's title: a stop, an occasion, a quote's price, money left */
  what: string
  /** When it was due (a day, or a time for a partner's answer) */
  due: string
}

/**
 * A partner's answer isn't here: when its deadline passes the partner sweep
 * cancels the stop and already emails the attention addresses
 * (partner_timeout, D83), so a second email would only repeat it. The
 * `partner` kind stays for when WhatsApp alerts warn before the deadline (#43).
 */
const LISTS: Array<[keyof Today, LateKind]> = [['quoteRequests', 'quote_request'], ['quotesOut', 'quote'], ['balances', 'balance']]

/** Today's red items as alerts, each keyed by what it is and when it was due */
export function lateAlerts(today: Today): LateAlert[] {
  const out: LateAlert[] = []
  for (const [list, kind] of LISTS) {
    for (const i of (today[list] as TodayItem[]).filter(i => i.late)) {
      // A quote request is late once; a quote or balance is late for its own date (a new date is a new alert)
      const key = kind === 'quote_request' ? `${kind}:${i.code}` : `${kind}:${i.code}:${i.due}`
      out.push({ kind, key: key.slice(0, 200), code: i.code, what: i.title, due: i.due })
    }
  }
  return out
}

/**
 * What to do with a host's untold alerts this run: send the ones still red,
 * and mark the rest not sent (answered, paid or cancelled before they were told)
 */
export function sortUntold<T extends { id: string, itemKey: string }>(untold: T[], red: Set<string>): { send: T[], stale: T[] } {
  return { send: untold.filter(w => red.has(w.itemKey)), stale: untold.filter(w => !red.has(w.itemKey)) }
}

const SAYS: Record<LateKind, string> = {
  partner: 'A partner hasn\'t answered',
  quote_request: 'A quote request is waiting',
  quote: 'A quote is at or past its last day to pay',
  balance: 'A balance is overdue'
}

/** "2026-12-15 14:00" for a time, the day as it is for a day */
export function dueText(due: string): string {
  return due.length > 10 ? `${due.slice(0, 10)} ${due.slice(11, 16)} GMT` : due
}

/** One email for a host's newly late items, with a link to each booking and to Today */
export function lateAlertMessage(host: { name: string, slug: string }, items: LateAlert[], base: string) {
  const n = items.length
  const today = `${base}/admin/${host.slug}`
  return {
    subject: `Senchi: ${n === 1 ? `${SAYS[items[0]!.kind]} (${items[0]!.code})` : `${n} items turned red on Today`} at ${host.name}`,
    text: [
      `${n === 1 ? 'This item' : 'These items'} turned red on Today at ${host.name}:`,
      '',
      ...items.map(i => `- ${i.code} · ${SAYS[i.kind]}: ${i.what} · ${i.kind === 'quote_request' ? 'asked' : 'due'} ${dueText(i.due)}\n  ${base}/admin/${host.slug}/bookings/${i.code}`),
      '',
      `Today: ${today}`,
      '',
      'Each item is emailed once, when it turns red. WhatsApp alerts take over when they exist (#43).'
    ].join('\n')
  }
}
