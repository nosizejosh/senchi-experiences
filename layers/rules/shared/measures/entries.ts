/**
 * The entries the money rules need (#1091, D432), pure so they are
 * unit-tested: reading an amount and a CSV, what may be entered, what is
 * missing, and what a booking cost to win. Integer pesewas. Kept out of
 * shared/utils, as sums.ts is.
 */
import { cleanTag } from '../../../booking/shared/utils/attribution'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { is, monthOf, no, realDay, share, type Dates, type TripKind, type Worked } from './sums'

export type EntryKind = 'cost' | 'cash' | 'spend'
export const COST_LINES = { people: 'People', scouts: 'Scouts', marketing: 'Marketing (not ads)', tools: 'Tools', legal: 'Legal', one_offs: 'One-offs' } as const
export const CASH_ACCOUNTS = { bank: 'Bank', paystack: 'Paystack' } as const
export interface Entry { kind: EntryKind, day: string, line: string, campaign: string, amountPesewas: number }
/** One as the page lists it: who entered it, how and when, and when it stopped counting */
export interface EntryRow extends Entry { id: string, how: string, by: string, enteredAt: string, endedAt: string | null, endedBy: string | null }

/** The database's own limit: GH₵1,000,000,000. Past it, it is a typing mistake */
const MOST_PESEWAS = 100_000_000_000
/** Nothing was spent on the platform before; a year typed wrong would ask for every month since */
const FIRST_DAY = '2026-01-01'
const SOURCE = /^[a-z0-9._-]{1,60}$/
/** A channel or a campaign as bookings keep it from their links (#275): "Easter 2027" is easter-2027. What can't be one stays as typed, to be refused in its own words */
export const asTag = (typed: string): string => typed.trim() ? cleanTag(typed) ?? typed.trim() : ''

/** "1,234.50" → 123450, digit by digit so nothing is rounded; null when it isn't an amount in cedis with at most two decimals */
export function amountFrom(typed: string): number | null {
  const m = /^(?:GH₵|GHS)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/i.exec(typed.trim())
  if (!m) return null
  const pesewas = Number(m[1]!.replaceAll(',', '')) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(pesewas) && pesewas <= MOST_PESEWAS ? pesewas : null
}

/** Why an entry can't be kept, in words; null when it can. A month still running may be entered, a day to come can't */
export function entryProblem(e: Entry, today: string): string | null {
  if (!realDay(e.day)) return `"${e.day}" isn't a day on the calendar`
  if (e.day < FIRST_DAY) return 'It is before 2026, when there was nothing to enter'
  if (e.day > today) return e.kind === 'cost' ? 'That month hasn\'t started' : 'That day hasn\'t come'
  if (!Number.isSafeInteger(e.amountPesewas) || e.amountPesewas < 0 || e.amountPesewas > MOST_PESEWAS) return 'The amount must be 0 or more, in cedis'
  if (e.kind === 'cost') return Object.hasOwn(COST_LINES, e.line) ? (e.day.endsWith('-01') ? null : 'A cost is for a whole month') : `"${e.line}" isn't a line: ${Object.keys(COST_LINES).join(', ')}`
  if (e.kind === 'cash') return Object.hasOwn(CASH_ACCOUNTS, e.line) ? null : `"${e.line}" isn't an account: ${Object.keys(CASH_ACCOUNTS).join(', ')}`
  if (!SOURCE.test(e.line)) return `"${e.line}" isn't a channel: small letters, numbers, dots and dashes, as its links have it`
  return e.campaign === '' || SOURCE.test(e.campaign) ? null : `"${e.campaign}" isn't a campaign: small letters, numbers, dots and dashes, as its links have it`
}

/** Each kind's columns in a CSV. A first row that names them is skipped */
export const CSV_COLUMNS: Record<EntryKind, string[]> = { cost: ['month', 'line', 'amount'], cash: ['date', 'account', 'amount'], spend: ['date', 'channel', 'campaign', 'amount'] }

/** One line's cells: quotes round a cell with a comma, "" for a quote. Null when a quote is never closed, or something follows one that is */
function cellsOf(line: string): string[] | null {
  const out: string[] = []
  let cell = ''
  let quoted = false
  let closed = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (line[i + 1] === '"') { cell += '"'; i++ }
      else { quoted = false; closed = true }
    }
    else if (c === ',') { out.push(cell.trim()); cell = ''; closed = false }
    else if (closed) { if (c.trim()) return null }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = '' }
    else cell += c
  }
  return quoted ? null : [...out, cell.trim()]
}

export interface Refused { line: number, text: string, why: string }
const keyOf = (e: Entry) => `${e.kind} ${e.day} ${e.line} ${e.campaign}`

/** A CSV read row by row: those that can be kept, and each that can't with its line and why. Nothing is guessed */
export function readCsv(kind: EntryKind, text: string, today: string): { entries: Entry[], refused: Refused[] } {
  const columns = CSV_COLUMNS[kind]
  const entries: Entry[] = []
  const refused: Refused[] = []
  const seen = new Map<string, number>()
  let headed = false
  text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).forEach((raw, i) => {
    if (!raw.trim()) return
    const line = i + 1
    const refuse = (why: string) => { refused.push({ line, text: raw.slice(0, 120), why }) }
    const cells = cellsOf(raw)
    if (!cells) return refuse('The quotes don\'t match')
    if (!headed && !entries.length && !refused.length) {
      headed = true
      if (cells.map(c => c.toLowerCase()).join() === columns.join()) return
    }
    if (cells.length !== columns.length) return refuse(`${cells.length} ${cells.length === 1 ? 'column' : 'columns'}, not ${columns.length}: ${columns.join(', ')}`)
    const amount = amountFrom(cells.at(-1)!)
    if (amount == null) return refuse(`"${cells.at(-1)}" isn't an amount in cedis, such as 1234.50`)
    if (kind === 'cost' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(cells[0]!)) return refuse(`"${cells[0]}" isn't a month, such as 2027-03`)
    const named = cells[1]!.toLowerCase()
    const e: Entry = { kind, day: kind === 'cost' ? `${cells[0]}-01` : cells[0]!, line: kind === 'cost' ? named.replace(/[\s-]+/g, '_') : kind === 'spend' ? asTag(cells[1]!) : named, campaign: kind === 'spend' ? asTag(cells[2]!) : '', amountPesewas: amount }
    const why = entryProblem(e, today)
    if (why) return refuse(why)
    const twice = seen.get(keyOf(e))
    if (twice) return refuse(`The same as line ${twice}: only one amount each`)
    seen.set(keyOf(e), line)
    entries.push(e)
  })
  return { entries, refused }
}

// ---------------------------------------------------------------- what is missing

const nextMonth = (month: string) => monthOf(addDays(`${month}-28`, 7))
/** Months from the first to the last, as 2027-03 */
export function monthsIn({ from, to }: Dates): string[] {
  const out: string[] = []
  for (let m = monthOf(from); m <= monthOf(to); m = nextMonth(m)) out.push(m)
  return out
}

/** What each month cost, for the months every line was entered (0 for a line with none); the others, with the lines they lack */
export function costsByMonth(entries: Entry[], months: string[]): { known: Map<string, number>, missing: Array<{ month: string, lines: string[] }> } {
  const known = new Map<string, number>()
  const missing: Array<{ month: string, lines: string[] }> = []
  for (const month of months) {
    const mine = entries.filter(e => e.kind === 'cost' && monthOf(e.day) === month)
    const lines = Object.keys(COST_LINES).filter(l => !mine.some(e => e.line === l))
    if (lines.length) missing.push({ month, lines })
    else known.set(month, mine.reduce((n, e) => n + e.amountPesewas, 0))
  }
  return { known, missing }
}

/**
 * The cash on a day: the bank's and Paystack's balances of the latest day that
 * has both, none older than `days`. Never two days added up: money moving from
 * Paystack to the bank in between would count twice. Without such a day, the
 * accounts that lack one, and the day the other was entered.
 */
export function cashOn(entries: Entry[], day: string, days: number): { pesewas: number | null, missing: string[], beside: string | null } {
  const from = addDays(day, 1 - days)
  const accounts = Object.keys(CASH_ACCOUNTS)
  const byDay = new Map<string, Map<string, number>>()
  for (const e of entries) if (e.kind === 'cash' && e.day <= day && e.day >= from) byDay.set(e.day, (byDay.get(e.day) ?? new Map()).set(e.line, e.amountPesewas))
  const latest = [...byDay].sort((a, b) => b[0].localeCompare(a[0]))
  const both = latest.find(([, has]) => accounts.every(a => has.has(a)))
  if (both) return { pesewas: [...both[1].values()].reduce((n, x) => n + x, 0), missing: [], beside: null }
  const last = latest[0]
  return { pesewas: null, missing: accounts.filter(a => !last?.[1].has(a)), beside: last?.[0] ?? null }
}

/** The day a channel's spend was first entered, whatever came of it */
export const firstSpend = (entries: Entry[], channel: string): string | null => entries.filter(e => e.kind === 'spend' && e.line === channel).map(e => e.day).sort()[0] ?? null

/**
 * The days in some dates each of a channel's campaigns has nothing entered,
 * from its first entry on ('' is spend with no campaign). Entered as 0 it has
 * stopped, and the days after are known to be 0 until an amount is entered
 * again; 0 with no campaign stops every campaign not entered that day.
 */
export function spendGaps(entries: Entry[], channel: string, { from, to }: Dates): Array<{ campaign: string, days: string[] }> {
  const byDay = new Map<string, Map<string, number>>()
  for (const e of entries) if (e.kind === 'spend' && e.line === channel && e.day <= to) byDay.set(e.day, (byDay.get(e.day) ?? new Map()).set(e.campaign, e.amountPesewas))
  const first = [...byDay.keys()].sort()[0]
  if (!first) return []
  const gaps = new Map<string, string[]>()
  const running = new Set<string>()
  for (let d = first; d <= to; d = addDays(d, 1)) {
    const spent = byDay.get(d)
    for (const [campaign, amount] of spent ?? []) {
      if (amount > 0) running.add(campaign)
      else running.delete(campaign)
    }
    for (const campaign of [...running]) {
      if (spent?.has(campaign)) continue
      if (spent?.get('') === 0) running.delete(campaign)
      else if (d >= from) gaps.set(campaign, [...gaps.get(campaign) ?? [], d])
    }
  }
  return [...gaps].map(([campaign, days]) => ({ campaign, days })).sort((a, b) => a.campaign.localeCompare(b.campaign))
}

export const channelsIn = (entries: Entry[]): string[] => [...new Set(entries.filter(e => e.kind === 'spend').map(e => e.line))].sort()
/** What ads cost in some dates on every channel, or null when a day of one was never entered */
export function adsIn(entries: Entry[], dates: Dates): number | null {
  if (channelsIn(entries).some(c => spendGaps(entries, c, dates).length)) return null
  return entries.reduce((n, e) => e.kind === 'spend' && e.day >= dates.from && e.day <= dates.to ? n + e.amountPesewas : n, 0)
}

// ---------------------------------------------------------------- what a booking cost to win

export interface Won { campaign: string | null, kind: TripKind, marginPesewas: number }
/**
 * What one channel's spend won. A campaign's spend goes to its own bookings in
 * equal parts; what no booking names goes to all the channel's. So each kind
 * of trip has what its bookings cost on average, and they add up to the spend.
 * Each kind also as a share of what its own bookings leave, and each campaign
 * by its own spend and bookings alone, so the one that costs too much shows.
 */
export function costOfWinning(channel: string, spends: Array<{ campaign: string, amountPesewas: number }>, won: Won[]): Worked[] {
  const spent = spends.reduce((n, s) => n + s.amountPesewas, 0)
  const cost = won.map(() => 0)
  let shared = 0
  const campaigns: Worked[] = []
  for (const [campaign, mine] of [...Map.groupBy(spends, s => s.campaign)].sort((a, b) => a[0].localeCompare(b[0]))) {
    const amount = mine.reduce((n, s) => n + s.amountPesewas, 0)
    const its = won.flatMap((w, i) => campaign && w.campaign === campaign ? [i] : [])
    if (its.length) for (const i of its) cost[i]! += amount / its.length
    else shared += amount
    const part = `campaign:${channel}:${campaign}`
    if (campaign && amount) campaigns.push(its.length ? { ...is(part, 'pesewas', Math.round(amount / its.length)), top: amount, bottom: its.length } : { ...no(part, 'pesewas', 'no_bookings'), top: amount, bottom: 0 })
  }
  if (!won.length) return [{ ...no(`channel:${channel}`, 'pesewas', 'no_bookings'), top: spent, bottom: 0 }, ...campaigns]
  const each = cost.map(c => c + shared / won.length)
  const kinds = [...new Set(won.map(w => w.kind))].sort()
  return [
    { ...is(`channel:${channel}`, 'pesewas', Math.round(spent / won.length)), top: spent, bottom: won.length },
    share(`share:${channel}`, spent, won.reduce((n, w) => n + w.marginPesewas, 0), 'no_margin'),
    ...kinds.flatMap((k) => {
      const its = won.flatMap((w, i) => w.kind === k ? [i] : [])
      const top = Math.round(its.reduce((n, i) => n + each[i]!, 0))
      return [{ ...is(`${k}:${channel}`, 'pesewas', Math.round(top / its.length)), top, bottom: its.length }, share(`${k}_share:${channel}`, top, its.reduce((n, i) => n + won[i]!.marginPesewas, 0), 'no_margin')]
    }),
    ...campaigns
  ]
}
