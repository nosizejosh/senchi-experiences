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
import { formatCedis, priceBasisLabel } from './money'
import { LAUNCH_TERMS, termsLine, type RefundTier } from './cancellation'
import { whenItRuns } from './scheduleRules'

export interface FaqFacts {
  /** stay_night is a stay; anything else is something to do */
  kind: string
  partnerName: string
  guestPricePesewas: number | null
  priceBasis: string
  durationMinutes: number | null
  minGuests: number
  maxGuests: number | null
  minNights?: number
  noticeHours?: number | null
  included: string[]
  excluded: string[]
  meetingPoint: string | null
  /** instant | on_request | quote | mixed */
  bookingMode: string
  /** The product's own cancellation terms (D75); none means the launch terms */
  ownTerms?: RefundTier[] | null
  schedule?: { rules: Array<{ daysOfWeek: number[], startTimes: string[] }> } | null
}

export interface Faq { q: string, a: string }

const words = (w: string[]) => w.length <= 1 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`
const sentence = (s: string) => /[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`

function duration(m: number): string {
  if (m < 60) return `${m} minutes`
  if (m % 60 === 0) return m === 60 ? '1 hour' : `${m / 60} hours`
  return `${Math.floor(m / 60)} hours ${m % 60} minutes`
}

/** The questions a product's page answers, in the order a guest asks them */
export function productFaqs(p: FaqFacts, seller: string): Faq[] {
  const stay = p.kind === 'stay_night'
  const out: Faq[] = []
  const price = formatCedis(p.guestPricePesewas)
  if (price) {
    const basis = priceBasisLabel(p.priceBasis)
    out.push({ q: 'How much is it?', a: `${price}${basis ? ` ${basis}` : ''}, paid on Paystack by mobile money or card.` })
  }
  const runs = (p.schedule?.rules ?? []).map(whenItRuns).filter(Boolean)
  if (runs.length && !stay) out.push({ q: 'When does it run?', a: sentence(words([...new Set(runs)])) })
  if (p.durationMinutes && !stay) out.push({ q: 'How long does it take?', a: `About ${duration(p.durationMinutes)}.` })
  if (p.meetingPoint) out.push({ q: stay ? 'Where is it?' : 'Where do we meet?', a: sentence(p.meetingPoint) })
  // One sentence per item, as the partner wrote them, so their capitals stay right
  if (p.included.length) out.push({ q: 'What\'s included?', a: p.included.map(sentence).join(' ') })
  if (p.excluded.length) out.push({ q: 'What isn\'t included?', a: p.excluded.map(sentence).join(' ') })
  if (stay) {
    if (p.maxGuests) out.push({ q: 'How many people does it sleep?', a: `Up to ${p.maxGuests === 1 ? '1 person' : `${p.maxGuests} people`}.` })
    if (p.minNights && p.minNights > 1) out.push({ q: 'How many nights do we need to stay?', a: `At least ${p.minNights} nights.` })
  }
  else {
    const who = p.maxGuests ? `${p.minGuests} to ${p.maxGuests} people` : `${p.minGuests === 1 ? '1 person' : `${p.minGuests} people`} or more`
    out.push({ q: 'How many people can come?', a: `${who.charAt(0).toUpperCase()}${who.slice(1)}.` })
    if (p.noticeHours) out.push({ q: 'How far ahead do I need to book?', a: `At least ${p.noticeHours} hours ahead.` })
  }
  const confirmed: Record<string, string> = {
    instant: 'Yes: it\'s booked as soon as you pay.',
    on_request: `${p.partnerName} confirms it after you pay. If they can't, you get all your money back.`,
    quote: 'It\'s priced for your group first. Nothing is paid until you agree the price.',
    mixed: `Some dates are booked as soon as you pay; on others ${p.partnerName} confirms it after you pay, or you get all your money back.`
  }
  if (confirmed[p.bookingMode]) out.push({ q: 'Is it confirmed straight away?', a: confirmed[p.bookingMode]! })
  const terms = termsLine(p.ownTerms ?? LAUNCH_TERMS)
  if (terms) out.push({ q: 'Can I cancel?', a: p.ownTerms ? terms : `${terms} Your occasion's terms may differ; the Book screen shows yours.` })
  out.push({ q: 'Who runs it?', a: `${p.partnerName} runs it. It's sold by ${seller}.` })
  return out
}
