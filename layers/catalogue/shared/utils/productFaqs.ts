/**
 * A product's questions and answers (#50, D96): built only from the facts
 * on its page (price, when it runs, how long, where to meet, what's in and
 * out, who can come, notice, how it's confirmed, cancelling, who runs it),
 * so nothing is said that the page doesn't already say. The page shows them
 * under "Questions" and JSON-LD carries the same list as a FAQPage; a
 * question whose fact is missing is left out.
 *
 * Shared by the app and the server; tests in tests/unit/catalogue/product-faqs.test.ts.
 */
import { formatCedis, unitPriceWords } from './money'
import { formatDate } from './intlFormat'
import { LAUNCH_TERMS, termsLine, type RefundTier } from './cancellation'
import { whenItRuns } from './scheduleRules'
import { peakDatesText, rateRows, type StayRates } from './stayRates'

export interface FaqFacts {
  /** The launch cancellation terms now (System → Themes, #659); as built when not given */
  launchTerms?: RefundTier[] | null
  /** stay_night is a stay; anything else is something to do */
  kind: string
  partnerName: string
  guestPricePesewas: number | null
  /** A stay's weekend and peak nights (#209): the price is then the lowest */
  priceFrom?: boolean
  rates?: StayRates | null
  priceBasis: string
  durationMinutes: number | null
  minGuests: number
  maxGuests: number | null
  minNights?: number
  noticeHours?: number | null
  included: string[]
  excluded: string[]
  meetingPoint: string | null
  /** instant | on_request | quote */
  bookingMode: string
  /** The product's own cancellation terms (D75); none means the launch terms */
  ownTerms?: RefundTier[] | null
  schedule?: { rules: Array<{ daysOfWeek: number[], startTimes: string[], from?: string, until?: string | null, minNights?: number | null }>, closedDates?: string[] } | null
}

export interface Faq { q: string, a: string }

const words = (w: string[]) => w.length <= 1 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`
const sentence = (s: string) => /[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`

function duration(m: number): string {
  if (m < 60) return `${m} minutes`
  if (m % 60 === 0) return m === 60 ? '1 hour' : `${m / 60} hours`
  return `${Math.floor(m / 60)} hours ${m % 60} minutes`
}

const niceDay = (iso: string) => formatDate(new Date(`${iso.slice(0, 10)}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/** One schedule rule as the page's "When it runs" says it, with its dates when it has them */
function runLine(r: { daysOfWeek: number[], startTimes: string[], from?: string, until?: string | null }, today: string): string {
  const dates = [r.from && r.from > today ? `from ${niceDay(r.from)}` : '', r.until ? `until ${niceDay(r.until)}` : ''].filter(Boolean).join(' ')
  return `${whenItRuns(r)}${dates ? ` (${dates})` : ''}`
}

/** The questions a product's page answers, in the order a guest asks them; `today` as YYYY-MM-DD */
export function productFaqs(p: FaqFacts, seller: string, today = new Date().toISOString().slice(0, 10)): Faq[] {
  const stay = p.kind === 'stay_night'
  const out: Faq[] = []
  const price = unitPriceWords(p)
  if (price) {
    // Weekend and peak nights (#209), as the page lists them
    const rows = rateRows(p.guestPricePesewas, p.rates, today).filter(r => r.rate !== 'weekday')
      .map(r => `${r.when} are ${formatCedis(r.pricePesewas)}${r.dates ? ` (${peakDatesText(r.dates)})` : ''}.`)
    out.push({ q: 'How much is it?', a: [sentence(`${price.charAt(0).toUpperCase()}${price.slice(1)}`), ...rows].join(' ') })
  }
  const runs = (p.schedule?.rules ?? []).map(r => runLine(r, today)).filter(Boolean)
  if (runs.length && !stay) {
    // The closed days the page lists too (its first six)
    const closed = (p.schedule?.closedDates ?? []).filter(d => d >= today)
    const not = closed.length ? ` Not running on ${closed.slice(0, 6).map(niceDay).join(', ')}${closed.length > 6 ? ` and ${closed.length - 6} more days` : ''}.` : ''
    out.push({ q: 'When does it run?', a: `${sentence(words([...new Set(runs)]))}${not}` })
  }
  if (p.durationMinutes && !stay) out.push({ q: 'How long does it take?', a: `About ${duration(p.durationMinutes)}.` })
  if (p.meetingPoint) out.push({ q: stay ? 'Where is it?' : 'Where do we meet?', a: sentence(p.meetingPoint) })
  // One sentence per item, as the partner wrote them, so their capitals stay right
  if (p.included.length) out.push({ q: 'What\'s included?', a: p.included.map(sentence).join(' ') })
  if (p.excluded.length) out.push({ q: 'What isn\'t included?', a: p.excluded.map(sentence).join(' ') })
  if (stay) {
    if (p.maxGuests) out.push({ q: 'How many people does it sleep?', a: `Up to ${p.maxGuests === 1 ? '1 person' : `${p.maxGuests} people`}.` })
    // The stay's own fewest nights, then each arrival day's, as "When it runs" lists them (#215)
    const byDay = (p.schedule?.rules ?? []).filter(r => (r.minNights ?? 0) > 1 && (!r.until || r.until >= today))
      .map(r => `${runLine(r, today)}: at least ${r.minNights} nights when you arrive then.`)
    const peak = p.rates?.peakMinNights && p.rates.peakMinNights > (p.minNights ?? 1) && p.rates.peakDates.some(d => d.to >= today) ? `At least ${p.rates.peakMinNights} nights when you arrive on a peak date.` : ''
    const nights = [p.minNights && p.minNights > 1 ? `At least ${p.minNights} nights.` : '', ...byDay, peak].filter(Boolean)
    if (nights.length) out.push({ q: 'How many nights do we need to stay?', a: nights.join(' ') })
  }
  else {
    const who = p.maxGuests ? `${p.minGuests} to ${p.maxGuests} people` : `${p.minGuests === 1 ? '1 person' : `${p.minGuests} people`} or more`
    out.push({ q: 'How many people can come?', a: `${who.charAt(0).toUpperCase()}${who.slice(1)}.` })
    if (p.noticeHours) out.push({ q: 'How far ahead do I need to book?', a: `At least ${p.noticeHours} hours ahead.` })
  }
  // The page's Booking label, with what it means under D80 and D81
  const confirmed: Record<string, string> = {
    instant: `Usually, yes: it's booked as soon as you pay. If the day's instant places are gone, ${p.partnerName} confirms it after you pay, or you get all your money back.`,
    on_request: `No: ${p.partnerName} confirms it after you pay. If they can't, you get all your money back.`,
    quote: 'It\'s by quote: your host prices it for your group before you pay.'
  }
  if (confirmed[p.bookingMode]) out.push({ q: 'Is it confirmed straight away?', a: confirmed[p.bookingMode]! })
  const terms = termsLine(p.ownTerms ?? (p.launchTerms?.length ? p.launchTerms : LAUNCH_TERMS))
  if (terms) out.push({ q: 'Can I cancel?', a: p.ownTerms ? terms : `${terms} Your occasion's terms may differ; the Book screen shows yours.` })
  out.push({ q: 'Who runs it?', a: `${p.partnerName} runs it. It's sold by ${seller}.` })
  return out
}
