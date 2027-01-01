/**
 * Public hunts sold by the ticket (#1114, D517). Pure: what stops one going on
 * sale, when it is decided, what is decided, and the words a ticket holder
 * gets. The money itself is the booking layer's. Unit-tested in
 * tests/unit/trails/hunt-ticket.test.ts.
 */
import { shortDay } from '../../../booking/shared/utils/partnerPortal'
import { brandLead, brandSignOff, type BrandNames } from '../../../themes/shared/utils/siteBrand'
import { HUNT_CHECKS, huntBlockers, huntCount, TEAMS_MAX, TEAMS_MIN } from './hunt'
import type { HuntRules } from './huntRules'
import type { HuntTicketRules } from './huntTicketRules'
import { EMPTY_TRAIL, type TrailDoc } from './trail'

export type IfShort = 'move' | 'refund'
export interface TicketAsk {
  product: string
  date: string
  from: string
  to: string
  least: number
  most: number
  ifShort: IfShort
  moveTo: string
  /** Whoever runs it has said yes to both days */
  agreed: boolean
  /** Said on its page before anyone buys; empty for none */
  prize: string
}
/** What the server read about the product, for `ticketBlockers()` */
export interface TicketProduct {
  /** It has a price a guest pays */
  priced: boolean
  /** On sale with no start times, so anyone can ask for it on any day */
  anyDay: boolean
  kind: string
  priceBasis: string
  bookingMode: string
  inStay: string
  /** Places a day its partner lets us sell without asking; 0 is no limit */
  allotment: number
  trail: TrailDoc | null
  /** It runs on days of its own already, today or later */
  runs: boolean
  /** Days closed for it, today or later */
  closed: string[]
  /** A hunt of it is on sale, being settled, or going ahead and still to come */
  standing: boolean
}

const HOUR_MS = 3_600_000
export const startsAt = (date: string, from: string) => new Date(`${date}T${from}:00Z`)
export const decideAt = (date: string, from: string, cutoffHours: number) => new Date(startsAt(date, from).getTime() - cutoffHours * HOUR_MS)
const addDay = (d: Date) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + 1); return x }
/** "Thu 11 Mar at 10:00" */
export const momentWords = (d: Date) => `${shortDay(d.toISOString().slice(0, 10))} at ${d.toISOString().slice(11, 16)}`

/**
 * What stops a hunt going on sale, in plain words. The trail, the day, the
 * daylight and the teams are held to the same rules as a hunt that is opened
 * (`huntBlockers()`), so nobody pays for one that could never be. Its marshals
 * and the walk round it are asked for when it is opened.
 */
export function ticketBlockers(a: TicketAsk, p: TicketProduct | null, rules: HuntTicketRules, hunts: HuntRules, now: Date, days: { latest: string, /** The first day people can book at a moment */ earliest: (at: Date) => string }): string[] {
  const out: string[] = []
  if (rules.open !== 'on') out.push('Selling hunts by the ticket is off: System → Planner, Hunts by the ticket')
  if (!p) return [...out, 'Choose the product it is sold as']
  if (!p.priced) out.push('Give its product a price first: Catalogue, the product, Price')
  if (p.anyDay) out.push('Its product is on sale with no start times, so people can ask for any day. Take it off sale, do this, then put it back')
  if (p.kind !== 'experience' || p.priceBasis !== 'per_person' || p.inStay !== 'no') out.push('Its product must be an experience priced per person, and not on the in-stay menu')
  if (p.bookingMode !== 'instant') out.push('Its product must book at once: a ticket can\'t wait for a partner\'s yes')
  if (p.allotment > 0 && p.allotment < a.most) out.push(`Its partner is asked after ${p.allotment} places a day: set that to 0, or to ${a.most} or more`)
  if (p.standing) out.push('This product has a hunt on sale or still to come')
  else if (p.runs) out.push('This product runs on other days too. A hunt by the ticket needs a product of its own, with no start times')
  const whole = Number.isInteger(a.least) && Number.isInteger(a.most)
  if (!whole || a.least < 2) out.push('The least number is 2 or more')
  else if (a.least > a.most) out.push('The least number can\'t be more than the most')
  const holds = TEAMS_MAX * hunts.teamPeople
  if (whole && a.most > holds) out.push(`${TEAMS_MAX} teams of ${hunts.teamPeople} hold ${holds} players at most`)
  const doc = p.trail ?? EMPTY_TRAIL
  if (!p.trail) out.push('Write its trail first: Catalogue, the product, Treasure trail')
  for (const [i, date] of (a.ifShort === 'move' ? [a.date, a.moveTo] : [a.date]).entries()) {
    const most = Math.min(Math.max(2, whole ? a.most : 2), holds)
    const day = huntBlockers({
      trail: doc,
      uses: doc.treasures.filter(t => !t.byWater).map(t => t.id),
      date,
      from: a.from,
      to: a.to,
      teams: Math.max(TEAMS_MIN, Math.ceil(most / hunts.teamPeople)),
      people: most,
      // Named when the hunt is opened: here only the trail and the day are looked at
      marshals: Array.from({ length: most }, (_, n) => `Marshal ${n}`),
      crossing: { none: true },
      checks: HUNT_CHECKS.map(c => c.key),
      now
    }, hunts).filter(b => p.trail || !b.startsWith('Use at least'))
    out.push(...(i ? day.map(b => `The second day: ${b.charAt(0).toLowerCase()}${b.slice(1)}`) : day))
    if (p.closed.includes(date)) out.push(`${i ? 'The second day' : 'The day'} is closed for this product: Catalogue, the product, Closed dates`)
    if (date > days.latest) out.push(`${i ? 'The second day' : 'The day'} is further ahead than people can book`)
  }
  const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d))
  const isTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(a.from)
  if (isDay(a.date) && isTime) {
    const first = decideAt(a.date, a.from, rules.cutoffHours)
    if (first <= now) out.push(`It is decided ${rules.cutoffHours} hours before the start, and that has passed: choose a later day`)
    if (a.ifShort === 'move' && isDay(a.moveTo)) {
      if (a.moveTo <= a.date) out.push('The second day must come after the first')
      // Whoever is moved has at least a day to say it doesn't suit them
      else if (a.moveTo < days.earliest(first)) out.push('The second day is sooner than people can book by then (System → Bookings, the first day people can book from): choose a later one')
      else if (decideAt(a.moveTo, a.from, rules.cutoffHours).getTime() < addDay(first).getTime()) out.push('Leave more time before the second day: it is counted again before that one')
    }
  }
  if (a.ifShort === 'move' && !a.agreed) out.push('Confirm that whoever runs it has agreed to both days')
  return [...new Set(out)]
}

export type Verdict = 'wait' | 'going' | 'short' | 'late'
/**
 * What is decided, from the tickets paid for (`sold`) and the places someone
 * is paying for this minute (`held`). `late`: nobody decided it before it
 * started, so a person does.
 */
export function ticketVerdict(t: { least: number, decideAt: Date, startsAt: Date, sold: number, held: number, graceMinutes: number }, now: Date): Verdict {
  if (now < t.decideAt) return 'wait'
  if (t.sold >= t.least) return 'going'
  if (now >= t.startsAt) return 'late'
  if (t.sold + t.held >= t.least && now.getTime() < t.decideAt.getTime() + t.graceMinutes * 60_000) return 'wait'
  return 'short'
}

/** The headline until it is reached: a reason to bring a friend */
export const needWords = (sold: number, least: number): string => sold >= least ? 'It\'s on' : `${huntCount(least - sold)} more and it's on`

/** What is promised before anyone pays, in the page's voice */
export function promiseWords(t: { least: number, decideAt: Date, ifShort: IfShort, moveTo: string | null }): string {
  const when = momentWords(t.decideAt)
  return t.ifShort === 'move' && t.moveTo
    ? `It goes ahead with ${t.least} players or more. If fewer have paid by ${when}, it moves to ${shortDay(t.moveTo)}, same time, and your ticket moves with it. If that day doesn't suit you, tell me before it is counted again and all your money goes back.`
    : `It goes ahead with ${t.least} players or more. If fewer have paid by ${when}, it is off and all your money goes back.`
}

export interface TicketNews {
  what: 'on' | 'moved' | 'refunded' | 'unpaid'
  title: string
  code: string
  link: string
  /** The day it was for */
  date: string
  from: string
  /** The day it moved to, and until when somebody can still say no */
  moveTo?: string | null
  until?: Date | null
  /** Called off by a person, in their words */
  calledOff?: string | null
  brand: BrandNames
}
const ended = (s: string) => /[.!?]$/.test(s) ? s : `${s}.`
/** What a ticket holder is told: a text and an email. The sponsor is never named in either */
export function ticketNews(n: TicketNews): { sms: string, subject: string, text: string, /** The same in one line, for WhatsApp's `hunt_news` (#1338) */ line: string } {
  const day = shortDay(n.date)
  const why = n.calledOff ? ended(n.calledOff) : 'Too few people had tickets by the cutoff.'
  const said = n.what === 'on'
    ? { subject: `${n.title} is on (${n.code})`, first: `${n.title} is on: ${day} at ${n.from}.`, next: 'Your booking\'s page has the way into the lobby. Send it to everyone you got a ticket for: each plays on their own phone.' }
    : n.what === 'moved'
    ? { subject: `${n.title} moves to ${shortDay(n.moveTo!)} (${n.code})`, first: `${n.title} moves from ${day} to ${shortDay(n.moveTo!)}, same time, ${n.from}. ${why}`, next: `Your ticket has moved with it. If that day doesn't suit you, ask from your booking's page before ${momentWords(n.until!)} and all your money goes back.` }
    : { subject: `${n.title} on ${day} is off (${n.code})`, first: `${n.title} on ${day} is off. ${why}`, next: n.what === 'refunded' ? 'All your money goes back to where it came from. You don\'t need to do anything.' : 'You hadn\'t paid yet, so nothing was taken. If a payment was going through, it comes back in full.' }
  return {
    sms: `${brandLead(n.brand)}: ${said.first} ${said.next} ${n.code}. ${n.link}`,
    subject: said.subject,
    line: `${said.first} ${said.next}`.replace(/\s+/g, ' ').trim(),
    text: [said.first, '', said.next, '', `Your booking: ${n.link}`, '', brandSignOff(n.brand, null)].join('\n')
  }
}
