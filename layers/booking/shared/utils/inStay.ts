/**
 * In-stay ordering (#66, D309 to D312), pure and unit-tested
 * (tests/unit/booking/in-stay.test.ts): who is staying, which times a thing
 * can still be ordered for, where it sits on the menu, and how the host's
 * taps move an order along, in whatever order they reach the server. Ghana
 * is on GMT all year, so a clock time in Accra is a UTC time.
 */
import { addDaysIso } from '../../../catalogue/shared/utils/quote'
import { daysBefore, type PartnerTier } from '../../../catalogue/shared/utils/cancellation'

export const ITEM_STATUSES = ['waiting', 'new', 'seen', 'on_way', 'done', 'cant'] as const
export type ItemStatus = typeof ITEM_STATUSES[number]
export type ItemTap = 'seen' | 'on_way' | 'done'
export type StayTapKind = ItemTap | 'arrived' | 'left'
export type CantReason = 'cook' | 'time' | 'stock' | 'other'

/** A QR card's code, as in /in/<code> */
export const isUnitCode = (s: string) => /^[A-HJ-NP-Z2-9]{12}$/.test(s)

/** The nights a booking has a flat for: from its first stay line there to the morning after its last night; null when none stands */
export function stayWindow(lines: Array<{ productId: string | null, onDate: string, status: string }>, unitProductId: string, trip: { date: string, nights: number | null }): { from: string, until: string } | null {
  const mine = lines.filter(l => l.productId === unitProductId && l.status === 'accepted')
  if (!mine.length) return null
  const from = mine.map(l => l.onDate).sort()[0]!
  const until = addDaysIso(trip.date, trip.nights ?? 1)
  return until > from ? { from, until } : { from, until: addDaysIso(from, 1) }
}

/** Staying now: from the day they arrive to the day they leave, both included */
export const stayingOn = (w: { from: string, until: string }, day: string) => day >= w.from && day <= w.until

export interface OfferSlot { date: string, time: string, free: number, closed: boolean }
export interface OfferedTime { date: string, time: string, left: number }

const IN_FLAT = new Set(['add_on', 'meal'])

/**
 * The times a thing can still be ordered for: its open departures with room,
 * inside the stay, at least its notice ahead. An all-day thing ('') counts
 * its notice to the end of that day. On the day they leave, meals and extras
 * stop at the check-out hour. `why` says why there is none.
 */
export function offeredTimes(slots: OfferSlot[], o: { kind: string, noticeHours: number, need: number, stay: { from: string, until: string }, checkoutHour: number, now: Date }): { times: OfferedTime[], why: 'too_late' | 'full' | 'closed' | null } {
  const earliest = o.now.getTime() + o.noticeHours * 3_600_000
  const inStay = slots.filter(s => stayingOn(o.stay, s.date) && !(s.date === o.stay.until && IN_FLAT.has(o.kind) && (s.time || '00:00') > `${String(o.checkoutHour).padStart(2, '0')}:00`))
  const open = inStay.filter(s => !s.closed)
  const inTime = open.filter(s => Date.parse(`${s.date}T${s.time || '23:59'}:00Z`) >= earliest)
  const times = inTime.filter(s => s.free >= o.need).map(s => ({ date: s.date, time: s.time, left: s.free })).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
  return { times, why: times.length ? null : inTime.length ? 'full' : open.length ? 'too_late' : 'closed' }
}

export type MenuGroup = 'evening' | 'morning' | 'day' | 'out'
export const MENU_GROUPS: MenuGroup[] = ['evening', 'morning', 'day', 'out']
/** Where a thing sits on the menu: trips and cars under Out and about, the rest by the time of day it runs */
export function menuGroup(kind: string, times: string[]): MenuGroup {
  if (['transfer', 'experience', 'day_pass'].includes(kind)) return 'out'
  const first = times.filter(Boolean).sort()[0]
  if (!first) return 'day'
  return first < '11:00' ? 'morning' : first >= '16:00' ? 'evening' : 'day'
}
export const MENU_TITLE: Record<MenuGroup, string> = { evening: 'Evenings', morning: 'Mornings', day: 'Any time', out: 'Out and about' }

/** When a thing is: an any-time one counts to the end of its day, as its notice does */
export const itemTime = (date: string, time: string) => new Date(`${date}T${time || '23:59'}:00Z`)

/**
 * Until when a guest may move or cancel a thing they ordered (#724, D338), or
 * why they can't. `changeHours` is the order's own copy of the host's rule.
 * Never once the host is on the way with it; never a partner's thing whose
 * partner would keep part of its rate this close to it, since someone has to
 * settle that money.
 */
export function guestChange(i: { status: ItemStatus, date: string, time: string, partner: boolean, partnerTerms: PartnerTier[] | null }, o: { changeHours: number | null, now: Date }): { until: string } | { why: 'off' | 'going' | 'late' | 'partner' } {
  if (o.changeHours === null) return { why: 'off' }
  if (i.status !== 'new' && i.status !== 'seen') return { why: 'going' }
  const until = new Date(itemTime(i.date, i.time).getTime() - o.changeHours * 3_600_000)
  if (until.getTime() <= o.now.getTime()) return { why: 'late' }
  if (i.partner) {
    const left = daysBefore(i.date, o.now.toISOString().slice(0, 10))
    // No scale on file is not "keeps nothing": a person asks the partner
    const keeps = i.partnerTerms?.length ? [...i.partnerTerms].sort((a, b) => b.minDaysBefore - a.minDaysBefore).find(t => left >= t.minDaysBefore)?.partnerKeepsPercent ?? 100 : 100
    if (keeps > 0) return { why: 'partner' }
  }
  return { until: until.toISOString() }
}
export const CHANGE_WHY: Record<'off' | 'going' | 'late' | 'partner', string> = {
  off: 'Ask a person to change this one.',
  going: 'Your host is already on it, so ask a person to change it.',
  late: 'It\'s too close to its time to change here. Ask a person.',
  partner: 'Someone outside is booked for this one, so ask a person to change it.'
}

const RANK: Record<string, number> = { waiting: 0, new: 1, seen: 2, on_way: 3, done: 4 }
/**
 * What a tap does to an item. A tap can arrive long after it was made, and
 * after a later one from another phone: it never moves an item back. An item
 * the host can't do, or not paid, takes no tap (`too_late`).
 */
export function tapItem(status: ItemStatus, kind: ItemTap): { status: ItemStatus, result: 'applied' | 'too_late', moved: boolean } {
  if (status === 'cant' || status === 'waiting') return { status, result: 'too_late', moved: false }
  const moved = RANK[kind]! > RANK[status]!
  return { status: moved ? kind : status, result: 'applied', moved }
}

/** The next big button for an item */
export const nextTap = (status: ItemStatus): { kind: ItemTap, label: string } | null =>
  status === 'new' ? { kind: 'seen', label: 'I\'ve seen it' } : status === 'seen' ? { kind: 'on_way', label: 'On its way' } : status === 'on_way' ? { kind: 'done', label: 'Done' } : null

/** A phone's clock can be wrong: a tap's time is kept between when it could first have been made and now */
export function clampTap(at: string, notBefore: Date, now: Date): Date {
  const t = Date.parse(at)
  if (Number.isNaN(t)) return now
  return new Date(Math.min(Math.max(t, notBefore.getTime()), now.getTime()))
}

/**
 * Whether the guest says how many people a thing is for (#1012, D419): one
 * priced a person, and a car or a group's thing that takes only so many. One
 * price whoever comes (a cake) has nothing to ask.
 */
export const asksPeople = (p: { priceBasis: string, maxGuests: number | null }) => p.priceBasis === 'per_person' || ((p.priceBasis === 'car' || p.priceBasis === 'group') && !!p.maxGuests)
/** How many cars or groups that many people take, or the people themselves where `seats` is null */
export const needFor = (people: number, seats: number | null) => seats ? Math.ceil(people / seats) : people
/** "1 minibus", "2 cars" */
export const countOf = (n: number, unit: { one: string, many: string }) => `${n} ${n === 1 ? unit.one : unit.many}`
const peopleWords = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
/** What an order keeps beside a car or a group's thing: "2 cars for 5 people", on the bill too */
export const saidLabel = (unitLabel: string, people: number) => `${unitLabel} for ${peopleWords(people)}`
/** "for 2"; "for 5 people (2 cars)" where the guest said how many; a cake, or a car ordered before they were asked, as it is */
export function forPeople(i: { label: string, priceBasis: string, people: number, unitLabel?: string }): string {
  if (i.priceBasis === 'per_person') return `${i.label} for ${i.people}`
  const said = ` for ${peopleWords(i.people)}`
  if (!i.unitLabel?.endsWith(said)) return i.label
  const taken = i.unitLabel.slice(0, -said.length)
  return `${i.label}${said}${taken.startsWith('1 ') ? '' : ` (${taken})`}`
}

/** The last four digits of a phone, however it was written; null for one too short to have them */
export function lastFour(phone: string | null | undefined): string | null {
  const d = (phone ?? '').replace(/\D/g, '')
  return d.length >= 7 ? d.slice(-4) : null
}

export const CANT_WORDS: Record<CantReason, string> = { cook: 'the cook isn\'t free', time: 'there isn\'t time', stock: 'something it needs has run out', other: 'it can\'t be done this time' }

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** What the guest reads about one item (canvas "after paying"): the host's last tap, with its time. `onCredit`: nothing was paid, it is on the company's bill (#723) */
export function guestItemWords(i: { status: ItemStatus, statusAt: string | null, paidAt: string | null, cantReason?: CantReason | null, refundSent?: boolean, amount: string, onCredit?: boolean, guestCancelled?: boolean, moved?: boolean, /** The stay moved to days it isn't offered on (#793) */ stayMoved?: boolean }, o: { host: string, unseenMinutes: number, now: Date, /** The whole booking was cancelled: that decided what goes back */ ended?: boolean }): { title: string, line: string | null, askPerson: boolean } {
  const at = i.statusAt ? i.statusAt.slice(11, 16) : ''
  if (o.ended && i.status !== 'done') return { title: 'Cancelled with your booking', line: null, askPerson: false }
  const back = i.onCredit ? `${i.amount} is off your company's bill.` : `${i.amount} ${i.refundSent ? 'is on its way back to you.' : 'is coming back to you; your host is sending it.'}`
  if (i.status === 'cant' && i.guestCancelled) return { title: 'You cancelled this', line: back, askPerson: false }
  if (i.status === 'cant' && i.stayMoved) return { title: 'Off, as your stay moved', line: `It isn't offered on your new dates. ${back}`, askPerson: false }
  if (i.status === 'cant') return { title: 'Not this time, sorry', line: `${capital(o.host)} can't do it: ${CANT_WORDS[i.cantReason ?? 'other']}. ${back}`, askPerson: true }
  if (i.status === 'done') return { title: 'Done. Enjoy it', line: at ? `From ${o.host}'s tap at ${at}.` : null, askPerson: false }
  if (i.status === 'on_way') return { title: 'On its way', line: `From ${o.host}'s tap at ${at}.`, askPerson: false }
  if (i.status === 'seen') return { title: `${capital(o.host)} has your order`, line: `From ${o.host}'s tap at ${at}.`, askPerson: false }
  if (i.status === 'new') {
    const by = new Date(Date.parse(i.paidAt ?? o.now.toISOString()) + o.unseenMinutes * 60_000)
    const late = by.getTime() <= o.now.getTime()
    return { title: `${i.moved ? 'Moved' : i.onCredit ? 'Ordered' : 'Paid'}. I'm letting ${o.host} know`, line: late ? `${capital(o.host)} hasn't seen it yet. Ask a person, so it isn't missed.` : `Not seen yet. If it's still like this at ${by.toISOString().slice(11, 16)}, ask a person.`, askPerson: late }
  }
  return { title: 'Not paid yet', line: null, askPerson: false }
}

/* ------------------------------------------------------------ the host app */

export interface HostItem { id: string, unit: string, who: string, label: string, date: string, time: string, status: ItemStatus, statusAt: string | null, paidAt: string, paid: number, note: string | null, owed: boolean, cantReason: CantReason | null, /** On the company's bill: nothing was paid (#723) */ onCredit?: boolean, /** The guest moved it, then (#724) */ movedAt?: string | null, /** The guest cancelled it */ byGuest?: boolean, /** It came off when staff moved the stay (#793) */ stayMoved?: boolean }
export interface HostStay { lineId: string, unit: string, who: string, guests: number, from: string, until: string, arriveTime: string, arrivedAt: string | null, leftAt: string | null }
export interface HostStop { id: string, unit: string | null, who: string, label: string, date: string, time: string, guests: number }
export interface HostDay { user: string, at: string, today: string, keepDays: number, unseenMinutes: number, canRefund: boolean, items: HostItem[], stays: HostStay[], stops: HostStop[] }
/** A tap waiting on the phone */
export interface QueuedTap { id: string, kind: StayTapKind, item?: string, line?: string, at: string, /** The guest's move this phone was showing (#724), null for none */ moved?: string | null }

/**
 * The kept Today on a later day: a phone with no signal past midnight still
 * works its day, from what it kept for tomorrow. Never earlier than the
 * server's, whatever the phone's clock says.
 */
export const onDay = (day: HostDay, phoneDay: string): HostDay => /^\d{4}-\d{2}-\d{2}$/.test(phoneDay) && phoneDay > day.today ? { ...day, today: phoneDay } : day

/** Today as the phone shows it: the server's copy with this phone's waiting taps on top */
export function withTaps(day: HostDay, taps: QueuedTap[]): HostDay {
  const out: HostDay = structuredClone(day)
  for (const t of [...taps].sort((a, b) => a.at.localeCompare(b.at))) {
    const i = t.item ? out.items.find(x => x.id === t.item) : null
    if (i && !(i.movedAt && (t.moved !== undefined ? t.moved !== i.movedAt : t.at < i.movedAt))) {
      const r = tapItem(i.status, t.kind as ItemTap)
      if (r.moved) Object.assign(i, { status: r.status, statusAt: t.at })
    }
    const s = t.line ? out.stays.find(x => x.lineId === t.line) : null
    if (s && t.kind === 'arrived') s.arrivedAt ??= t.at
    if (s && t.kind === 'left') s.leftAt ??= t.at
  }
  return out
}

export type HostRow = { key: string, time: string, unit: string | null, title: string, sub: string | null, item?: HostItem, tap?: { kind: StayTapKind, label: string, item?: string, line?: string } }
/** The chosen host layout (A, by the clock): new orders, what's next today, tomorrow, done */
export function hostRows(d: HostDay): { fresh: HostRow[], next: HostRow[], tomorrow: HostRow[], later: HostRow[], done: HostRow[], owed: HostItem[], /** Cancelled by the guest today (#724) */ off: HostItem[] } {
  const tomorrow = addDaysIso(d.today, 1)
  const fresh: HostRow[] = []
  const next: HostRow[] = []
  const later: HostRow[] = []
  const after: HostRow[] = []
  const done: HostRow[] = []
  for (const i of d.items) {
    if (i.status === 'cant') continue
    const n = nextTap(i.status)
    const row: HostRow = { key: `i${i.id}`, time: i.time, unit: i.unit, title: i.label, sub: [i.who, i.note ? `"${i.note}"` : null].filter(Boolean).join('. '), item: i, ...(n ? { tap: { ...n, item: i.id } } : {}) }
    // A new order is on top whatever its day; the rest wait for theirs
    if (i.status === 'new') fresh.push(row)
    else if (i.status === 'done') { if (i.date === d.today || i.statusAt?.slice(0, 10) === d.today) done.push(row) }
    else if (i.date <= d.today) next.push(row)
    else if (i.date === tomorrow) later.push(row)
    else after.push(row)
  }
  for (const s of d.stays) {
    const people = `${s.guests} ${s.guests === 1 ? 'person' : 'people'}`
    if (s.from === d.today) (s.arrivedAt ? done : next).push({ key: `a${s.lineId}`, time: s.arrivedAt ? s.arrivedAt.slice(11, 16) : s.arriveTime, unit: s.unit, title: s.arrivedAt ? `${s.who} is in` : `${s.who} arrives, ${people}`, sub: null, ...(s.arrivedAt ? {} : { tap: { kind: 'arrived' as const, label: 'They\'re in', line: s.lineId } }) })
    if (s.from === tomorrow) later.push({ key: `a${s.lineId}`, time: s.arriveTime, unit: s.unit, title: `${s.who} arrives, ${people}`, sub: null })
    if (s.until === d.today) (s.leftAt ? done : next).push({ key: `l${s.lineId}`, time: s.leftAt ? s.leftAt.slice(11, 16) : '', unit: s.unit, title: s.leftAt ? `${s.who} has left` : `${s.who} leaves today`, sub: null, ...(s.leftAt ? {} : { tap: { kind: 'left' as const, label: 'They\'ve left', line: s.lineId } }) })
    if (s.until === tomorrow) later.push({ key: `l${s.lineId}`, time: '', unit: s.unit, title: `${s.who} leaves`, sub: null })
  }
  for (const p of d.stops) {
    const row: HostRow = { key: `s${p.id}`, time: p.time, unit: p.unit, title: p.label, sub: `${p.who}, ${p.guests} ${p.guests === 1 ? 'person' : 'people'}` }
    if (p.date === d.today) next.push(row)
    else if (p.date === tomorrow) later.push(row)
  }
  const byTime = (a: HostRow, b: HostRow) => (a.time || '99').localeCompare(b.time || '99') || a.key.localeCompare(b.key)
  fresh.sort((a, b) => `${a.item!.date}${a.time}`.localeCompare(`${b.item!.date}${b.time}`))
  return { fresh, next: next.sort(byTime), tomorrow: later.sort(byTime), later: after.sort((a, b) => `${a.item!.date}${a.time}`.localeCompare(`${b.item!.date}${b.time}`)), done: done.sort(byTime), owed: d.items.filter(i => i.owed), off: d.items.filter(i => i.byGuest) }
}
