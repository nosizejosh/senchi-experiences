/**
 * What a booking costs to win, by channel and product (#1097, D501), pure so
 * it is unit-tested. A campaign's spend over the bookings its links brought,
 * against a share (R8's) of what a booking of its own product leaves us. That
 * is always worked out from the product's bookings; with too few, nobody can
 * say, and no fixed amount stands in for it. Integer pesewas.
 */
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { spendGaps, type Entry } from './entries'
import { is, lastDays, LOOKS_BACK, no, type Dates, type WhyNot, type Worked } from './sums'

export interface AdCampaign { id: string, channel: string, campaign: string, productId: string | null, startedOn: string, endedOn: string | null }
/** A booking by the day it was first paid, where it came from, the products in it and what is kept on all of it */
export interface WonBooking { id: string, day: string, channel: string | null, campaign: string | null, products: string[], keptPesewas: number }
export interface CostLimits { /** R8's share, in percent */ maxPercent: number, /** R8's days over it in a row */ days: number, contributionDays: number, leastBookings: number }

/** What one booking of a product leaves us on average, and of how many; null with too few to say */
export function contributionOf(productId: string | null, bookings: WonBooking[], day: string, l: Pick<CostLimits, 'contributionDays' | 'leastBookings'>): { pesewas: number | null, bookings: number } {
  const { from, to } = lastDays(day, l.contributionDays)
  const mine = productId ? bookings.filter(b => b.day >= from && b.day <= to && b.products.includes(productId)) : []
  return { pesewas: mine.length >= Math.max(1, l.leastBookings) ? mine.reduce((n, b) => n + b.keptPesewas, 0) / mine.length : null, bookings: mine.length }
}

/** `idle`: nothing was spent, so there is nothing to hold against a limit */
export type CostState = 'over' | 'inside' | 'idle' | 'unknown'
export interface CostOfWinning {
  state: CostState
  why: Extract<WhyNot, 'needs_spend' | 'few_bookings' | 'no_product'> | null
  spentPesewas: number | null
  won: number
  /** Spend for each booking won; null while none is */
  costPesewas: number | null
  /** What one booking of its product leaves us, over `eachOf` of them */
  eachPesewas: number | null
  eachOf: number
  /** The most one may cost to win; 0 when its bookings leave nothing */
  limitPesewas: number | null
}

/** The days a campaign's name was its own: from its start until the same name was logged again */
function ownDays(c: AdCampaign, all: AdCampaign[]): Dates {
  const next = all.filter(x => x.id !== c.id && x.channel === c.channel && x.campaign === c.campaign && x.startedOn > c.startedOn).map(x => x.startedOn).sort()[0]
  return { from: c.startedOn, to: next ? addDays(next, -1) : '9999-12-31' }
}
const overlap = (a: Dates, b: Dates): Dates => ({ from: a.from > b.from ? a.from : b.from, to: a.to < b.to ? a.to : b.to })
const inside = (day: string, d: Dates) => day >= d.from && day <= d.to
/**
 * What it cost in some of its days. Days it ran with nothing entered are
 * missing, never 0 (D432), those before its first entry too. What was spent
 * under its name after it was logged as ended isn't its own: `notLogged()` has it.
 */
function spentOn(c: AdCampaign, entries: Entry[], dates: Dates): number | null {
  const since = entries.filter(e => e.kind === 'spend' && e.line === c.channel && e.day >= c.startedOn)
  const mine = since.filter(e => e.campaign === c.campaign)
  const ran = overlap(dates, { from: c.startedOn, to: c.endedOn ?? dates.to })
  if (ran.from > ran.to) return 0
  const first = mine.map(e => e.day).sort()[0]
  if (!first || first > ran.from || spendGaps(since, c.channel, ran).some(g => g.campaign === c.campaign)) return null
  return mine.reduce((n, e) => inside(e.day, ran) ? n + e.amountPesewas : n, 0)
}

/** Some campaigns of one product on one channel, over the days R8 looks back on */
export function costOf(cs: AdCampaign[], all: AdCampaign[], entries: Entry[], bookings: WonBooking[], day: string, l: CostLimits): CostOfWinning {
  const window = lastDays(day, LOOKS_BACK.won)
  const each = contributionOf(cs[0]?.productId ?? null, bookings, day, l)
  let spent: number | null = 0
  const won = new Set<string>()
  for (const c of cs) {
    const dates = overlap(window, ownDays(c, all))
    const s = spentOn(c, entries, dates)
    spent = spent == null || s == null ? null : spent + s
    for (const b of bookings) if (b.channel === c.channel && b.campaign === c.campaign && inside(b.day, dates)) won.add(b.id)
  }
  const limit = each.pesewas == null ? null : Math.max(0, each.pesewas * l.maxPercent / 100)
  const out = { spentPesewas: spent, won: won.size, costPesewas: spent == null || !won.size ? null : Math.round(spent / won.size), eachPesewas: each.pesewas == null ? null : Math.round(each.pesewas), eachOf: each.bookings, limitPesewas: limit == null ? null : Math.round(limit) }
  if (spent == null) return { ...out, state: 'unknown', why: 'needs_spend' }
  if (spent === 0) return { ...out, state: 'idle', why: null }
  if (limit == null) return { ...out, state: 'unknown', why: cs[0]?.productId ? 'few_bookings' : 'no_product' }
  // With none won yet, what is spent already is the least the first one can cost
  return { ...out, state: spent > limit * Math.max(1, won.size) ? 'over' : 'inside', why: null }
}

/**
 * The days in a row up to `day` a campaign has been over, counted no further
 * than `most`. A day nobody can say about ends the count and is said in `why`:
 * it was neither over nor back inside, so what came before it isn't forgotten.
 */
export function daysOver(c: AdCampaign, all: AdCampaign[], entries: Entry[], bookings: WonBooking[], day: string, l: CostLimits, most: number): { days: number, why: WhyNot | null } {
  let days = 0
  for (let d = day; days < most && d >= c.startedOn; d = addDays(d, -1)) {
    const at = costOf([c], all, entries, bookings, d, l)
    if (at.state === 'unknown') return { days, why: at.why }
    if (at.state !== 'over') break
    days++
  }
  return { days, why: null }
}

/**
 * R8's parts for the playbook: each campaign running on the day, by the days it
 * has been over. Fewer than R8's with an unknown day before them is no answer:
 * read as back inside, it would close a breach that goes on, and start it again
 * a week later. Counted past R8's days, so raising them closes none either.
 */
export function overParts(all: AdCampaign[], entries: Entry[], bookings: WonBooking[], day: string, l: CostLimits, most: number): Worked[] {
  return all.filter(c => c.startedOn <= day && (c.endedOn == null || c.endedOn >= day)).map((c): Worked => {
    const over = daysOver(c, all, entries, bookings, day, l, Math.max(most, l.days))
    return over.why && over.days < l.days ? no(`over:${c.id}`, 'days', over.why) : is(`over:${c.id}`, 'days', over.days)
  })
}

export interface NotLogged { channel: string, campaign: string, spentPesewas: number, won: number }
/** Ad spend over R8's days that no logged campaign has, or that went on after one was logged as ended: nobody said what it was for, so it is held against no product */
export function notLogged(all: AdCampaign[], entries: Entry[], bookings: WonBooking[], day: string): NotLogged[] {
  const window = lastDays(day, LOOKS_BACK.won)
  const logged = (channel: string | null, campaign: string | null, on: string) => all.some(c => c.channel === channel && c.campaign === campaign && inside(on, ownDays(c, all)))
  const ran = (e: Entry) => all.some(c => c.channel === e.line && c.campaign === e.campaign && e.day >= c.startedOn && (!c.endedOn || e.day <= c.endedOn))
  const by = Map.groupBy(entries.filter(e => e.kind === 'spend' && e.amountPesewas > 0 && inside(e.day, window) && !ran(e)), e => `${e.line} ${e.campaign}`)
  return [...by.values()].map((es) => {
    const { line: channel, campaign } = es[0]!
    return { channel, campaign, spentPesewas: es.reduce((n, e) => n + e.amountPesewas, 0), won: campaign ? bookings.filter(b => b.channel === channel && b.campaign === campaign && inside(b.day, window) && !logged(channel, campaign, b.day)).length : 0 }
  }).sort((a, b) => b.spentPesewas - a.spentPesewas)
}

/** "100.50" as Meta writes money, in millionths, digit by digit so nothing is rounded; null when it isn't an amount */
export function microsFrom(spend: unknown): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,6})\d*)?$/.exec(typeof spend === 'number' ? String(spend) : typeof spend === 'string' ? spend.trim() : '')
  return m ? Number(m[1]) * 1_000_000 + Number((m[2] ?? '').padEnd(6, '0')) : null
}
