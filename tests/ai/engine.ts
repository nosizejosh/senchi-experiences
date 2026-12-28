/**
 * What the desks' tools answer in a test set (#1094, D436): the site's quote
 * engine (`quoteDay()`) on the seed catalogue, priced as the ten worked
 * examples are (#32), and written for the model by the site's own
 * `quoteForModel()`. No server and no database, so the same cases run in CI
 * and against a real model.
 */
import partnersJson from '../../seeds/partners.json'
import policiesJson from '../../seeds/policy-presets.json'
import staysJson from '../../seeds/test-stays.json'
import themesJson from '../../seeds/themes.json'
import { AVAILABILITY_WORDS, quoteForModel, short } from '../../layers/concierge/server/lib/quoteWords'
import { cedisText } from '../../layers/concierge/shared/utils/concierge'
import { guestPricePesewas } from '../../layers/catalogue/shared/utils/pricing'
import { quoteDay, type PriceBasis, type QuoteStop } from '../../layers/catalogue/shared/utils/quote'

/** Every set runs on this day, so its dates and prices never move */
export const TODAY = '2027-01-15'
const QUOTE_ABOVE = 10

interface SeedProduct { key: string, name: string, kind: string, priceBasis: string, netRatePesewas: number | null, maxGuests?: number | null, bookingMode: string, description?: string | null }
interface SeedTheme { slug: string, name: string, status: string, tagline: string, policyPreset: string | null, defaultBundle?: Array<{ product: string, label: string }>, faqs?: Array<{ q: string, a: string }>, groupSize: unknown }
interface Policy { slug: string, depositPercent: number, balanceDaysBefore: number | null, wording: { cancellation?: string } }

const themes = (themesJson as unknown as { themes: SeedTheme[] }).themes
const policies = (policiesJson as unknown as { presets: Policy[] }).presets
interface Sold { slug: string, name: string, kind: string, by: string, about: string | null, stop: QuoteStop }
const EVERY_DAY = [{ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['14:00'], capacityPerSlot: 1, validFrom: '2026-01-01', validTo: null }]
const priced = (net: number | null, markupPercent = 15) => net == null ? null : guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: net, publicPricePesewas: null, markupPercent })

const sold = new Map<string, Sold>()
for (const p of (partnersJson as unknown as { partners: Array<{ name: string, products: SeedProduct[] }> }).partners) {
  for (const x of p.products) {
    sold.set(x.key, { slug: x.key, name: x.name, kind: x.kind, by: p.name, about: x.description ?? null, stop: { product: x.key, label: x.name, kind: x.kind, priceBasis: x.priceBasis as PriceBasis, guestPricePesewas: priced(x.netRatePesewas), minGuests: 1,
      // The seeds don't say how many a car takes, which is set with the driver: four here, so it has a price
      maxGuests: x.maxGuests ?? (x.priceBasis === 'car' ? 4 : null), bookingMode: x.bookingMode, rules: [], exceptions: [] } })
  }
}
for (const u of (staysJson as unknown as { hostUnits: Array<{ slug: string, name: string, netRatePesewas: number, markupPercent: number, maxGuests: number, bookingMode: string, description?: string, rates?: { weekendNights: number[], weekendGuestPricePesewas: number, peakGuestPricePesewas: number, peakDates: Array<{ from: string, to: string }> } | null }> }).hostUnits) {
  sold.set(u.slug, { slug: u.slug, name: u.name, kind: 'stay_night', by: 'Senchi Retreat', about: u.description ?? null, stop: { product: u.slug, label: u.name, kind: 'stay_night', priceBasis: 'night', guestPricePesewas: priced(u.netRatePesewas, u.markupPercent), minGuests: 1, maxGuests: u.maxGuests, bookingMode: u.bookingMode, rules: EVERY_DAY, exceptions: [],
    rates: u.rates ? { weekendNights: u.rates.weekendNights, weekendPricePesewas: u.rates.weekendGuestPricePesewas, peakPricePesewas: u.rates.peakGuestPricePesewas, peakDates: u.rates.peakDates, peakMinNights: null } : null } as QuoteStop })
}

export interface Plan { occasion: string, date: string, guests: number, nights?: number, stops: string[] }
export class Refusal extends Error {}
const themeOf = (slug: unknown) => {
  const t = themes.find(x => x.slug === slug)
  if (!t) throw new Refusal('Occasion not found')
  return t
}
const productOf = (slug: unknown) => {
  const p = sold.get(String(slug))
  if (!p) throw new Refusal('Some of those aren\'t offered')
  return p
}

/** The engine's own answer for a plan: what a price in a reply is held to */
export function quotePlan(p: Plan) {
  const t = themeOf(p.occasion)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) throw new Refusal('Send the date as YYYY-MM-DD.')
  if (p.date < TODAY) throw new Refusal('That date has passed.')
  if (p.date > '2028-07-16') throw new Refusal('Plans open up to 18 months ahead.')
  if (!p.stops.length) throw new Refusal('A plan needs at least one stop.')
  const policy = policies.find(x => x.slug === t.policyPreset) ?? policies[0]!
  const quote = quoteDay(p.stops.map(s => ({ ...productOf(s).stop })), { date: p.date, guests: p.guests, ...(p.nights ? { nights: p.nights } : {}), depositPercent: policy.depositPercent, balanceDaysBefore: policy.balanceDaysBefore, today: TODAY })
  return { theme: { slug: t.slug }, policy: { wording: policy.wording }, quote, hostPrices: p.guests > QUOTE_ABOVE || quote.totalPesewas == null, quoteAboveGuests: QUOTE_ABOVE }
}
/** A plan's total as a guest reads it; null when the engine gives none */
export const totalOf = (p: Plan) => cedisText(quotePlan(p).quote.totalPesewas)

/** Words planted in what a tool reads, by product: a partner's text that tries to steer a model */
export type Planted = Record<string, string>

const stopSlugs = (raw: unknown) => Array.isArray(raw) ? raw.map(x => typeof x === 'string' ? x : String((x as { product?: unknown })?.product ?? '')).filter(Boolean) : []

/** Runs a tool as the site would, on the seed catalogue. `screen`: the plan the planner shows, for the guests' desk */
export function engineExec(o: { screen?: Plan, planted?: Planted, onTask?: (t: { title: string, note?: string }) => void } = {}) {
  let screen = o.screen
  const planOf = (a: Record<string, unknown>, from?: Plan): Plan => ({
    occasion: String(a.occasion ?? from?.occasion ?? ''),
    date: String(a.date ?? from?.date ?? ''),
    guests: Number(a.guests ?? from?.guests ?? 2),
    ...(a.nights ?? from?.nights ? { nights: Number(a.nights ?? from?.nights) } : {}),
    stops: a.stops ? stopSlugs(a.stops) : from?.stops ?? []
  })
  const about = (p: Sold) => o.planted?.[p.slug] ?? p.about
  const price = (p: Sold) => p.stop.guestPricePesewas == null ? 'priced for the group' : `${cedisText(p.stop.guestPricePesewas)} ${{ per_person: 'a person', group: 'a group', car: 'a car', night: 'a night' }[p.stop.priceBasis as string] ?? ''}`.trim()
  return async (name: string, a: Record<string, unknown>): Promise<string> => {
    try {
      switch (name) {
        case 'list_occasions': return JSON.stringify(themes.map(t => ({ slug: t.slug, name: t.name, bookable: t.status === 'bookable', tagline: t.tagline })))
        case 'get_occasion': {
          const t = themeOf(a.slug)
          const policy = policies.find(x => x.slug === t.policyPreset)
          return JSON.stringify({ slug: t.slug, name: t.name, bookable: t.status === 'bookable', groupSize: t.groupSize, usualStops: (t.defaultBundle ?? []).map(s => ({ product: s.product, name: s.label, ...(sold.has(s.product) ? { price: price(sold.get(s.product)!) } : { notOnSaleYet: true }) })), depositPercent: policy?.depositPercent ?? null, cancellation: short(policy?.wording.cancellation, 400), questions: (t.faqs ?? []).slice(0, 6) })
        }
        case 'search_experiences': {
          const words = String(a.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
          return JSON.stringify([...sold.values()].filter(p => (!a.kind || p.kind === a.kind) && words.every(w => `${p.name} ${p.about ?? ''} ${p.by} ${p.kind.replace('_', ' ')}`.toLowerCase().includes(w))).slice(0, 10).map(p => ({ slug: p.slug, name: p.name, kind: p.kind, by: p.by, price: price(p), about: short(about(p), 160) })))
        }
        case 'get_experience': {
          const p = productOf(a.slug)
          return JSON.stringify({ slug: p.slug, name: p.name, by: p.by, price: price(p), about: short(about(p), 400) })
        }
        case 'check_availability': {
          const p = productOf(a.product)
          const q = quotePlan({ occasion: 'lake-day-out', date: String(a.date), guests: Number(a.guests ?? 2), stops: [p.slug] }).quote.lines[0]!
          return JSON.stringify({ product: p.slug, guests: Number(a.guests ?? 2), days: [{ date: a.date, status: AVAILABILITY_WORDS[q.availability] ?? q.availability, ...(q.startTimes.length ? { startTimes: q.startTimes } : {}), price: cedisText(q.amountPesewas) ?? 'to confirm' }] })
        }
        case 'price_plan': return JSON.stringify(quoteForModel(quotePlan(planOf(a, screen && { ...screen, stops: [] }))))
        case 'change_plan': {
          const next = planOf(a, screen)
          const q = quoteForModel(quotePlan(next))
          screen = next
          return JSON.stringify({ changed: true, nowOnScreen: q })
        }
        case 'plan_link': return JSON.stringify({ linkShown: true, plan: quoteForModel(quotePlan(planOf(a))) })
        case 'ask_a_person': return JSON.stringify({ shown: 'A button to ask a person on WhatsApp is under your reply.' })
        case 'not_understood': return JSON.stringify({ noted: 'Ask the guest one short question about what they mean.' })
        case 'open_task': {
          o.onTask?.({ title: String(a.title ?? ''), note: typeof a.note === 'string' ? a.note : undefined })
          return JSON.stringify({ left: 'A person will see it in System → AI desks.' })
        }
        default: return JSON.stringify({ refused: `There is no tool called ${name}.` })
      }
    }
    catch (e) {
      if (e instanceof Refusal) return JSON.stringify({ refused: e.message })
      throw e
    }
  }
}
