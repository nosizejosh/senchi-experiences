import { v1Availability, v1ExperienceBySlug, v1Experiences, v1ThemeBySlug, v1Themes } from '../../../catalogue/server/utils/v1Read'
import { planDay, planRequest, PLAN_REQUEST_HELP, type PlannedDay } from '../../../catalogue/server/utils/planQuote'
import { planShareUrl } from '../../../catalogue/shared/utils/tripShare'
import { searchExperiences } from '../../../booking/server/mcp/tools'
import { availabilityDaysFor, cedisText } from '../../shared/utils/concierge'

/**
 * What each concierge tool does (#61, D249): the same functions the planner,
 * the public API and the MCP server use (`v1Read.ts`, `planDay()`), so every
 * price, date and place the model can say comes from the database and the
 * quote engine. Answers are short JSON with amounts already written as
 * GH₵, so the model copies them and never works one out. Nothing here takes
 * or returns contact details, holds places or takes money.
 */

export interface ConciergeStop { product: string, day?: number }
export interface ConciergePlan { date: string, guests: number, nights?: number, stops: ConciergeStop[] }

/** What a turn did besides talking: the client applies `plan`, shows `link` and the person button */
export interface ConciergeEffects {
  plan?: ConciergePlan & { labels: Record<string, string> }
  link?: { url: string, label: string }
  person?: boolean
  /** WhatsApp only: the model couldn't tell what the guest meant (D302) */
  notUnderstood?: boolean
}

export interface ToolContext {
  theme: { slug: string, name: string }
  origin: string
  plan: ConciergePlan
  effects: ConciergeEffects
  /** The most days one availability look covers (System → Concierge, #665) */
  availabilityDays?: number
  /** WhatsApp has no plan on a screen: a price names its occasion (D302) */
  channel?: 'whatsapp'
}

const KIND_WORDS: Record<string, string> = { experience: 'experience', meal: 'meal', day_pass: 'day pass', stay_night: 'stay', transfer: 'transfer', add_on: 'extra' }
const BASIS_WORDS: Record<string, string> = { per_person: 'a person', group: 'a group', car: 'a car', night: 'a night' }
const MODE_WORDS: Record<string, string> = { instant: 'confirmed at once', on_request: 'the partner confirms within hours', quote: 'priced by the host for the group', mixed: 'confirmed at once, or on request when busy' }
const AVAILABILITY_WORDS: Record<string, string> = { open: 'open', on_request: 'on request (the partner confirms)', closed: 'closed that day', full: 'full that day', too_short: 'needs more nights' }
const SOLD_OUT = 'sold out that day'

const short = (s: unknown, n = 240) => (typeof s === 'string' ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null)

/** A stop list as the quote engine takes it: slugs, or { product, day } */
function stopsFrom(raw: unknown): ConciergeStop[] | null {
  if (!Array.isArray(raw)) return null
  const out: ConciergeStop[] = []
  for (const x of raw.slice(0, 12)) {
    if (typeof x === 'string') out.push({ product: x })
    else if (x && typeof x === 'object' && typeof (x as ConciergeStop).product === 'string') {
      const day = (x as ConciergeStop).day
      out.push({ product: (x as ConciergeStop).product, ...(Number.isInteger(day) && day! > 0 ? { day } : {}) })
    }
  }
  return out
}

/** A priced day, in words and GH₵, for the model */
export function quoteForModel(d: PlannedDay) {
  const q = d.quote
  return {
    occasion: d.theme.slug,
    date: q.date,
    guests: q.guests,
    ...(q.nights && q.lines.some(l => l.kind === 'stay_night') ? { nights: q.nights } : {}),
    stops: q.lines.map(l => ({
      product: l.product,
      name: l.label,
      ...(l.day ? { day: l.day, date: l.date } : {}),
      for: l.unitLabel,
      price: cedisText(l.amountPesewas) ?? 'to confirm',
      availability: l.soldOut ? SOLD_OUT : AVAILABILITY_WORDS[l.availability] ?? l.availability,
      ...(l.startTimes.length ? { startTimes: l.startTimes } : {}),
      ...(l.fullTimes && l.availability !== 'full' ? { timesWithoutRoom: l.fullTimes } : {}),
      ...(l.note ? { note: l.note } : {})
    })),
    total: cedisText(q.totalPesewas) ?? `${cedisText(q.pricedTotalPesewas) ?? 'GH₵0'} so far, some prices to confirm`,
    ...(q.perPersonPesewas != null ? { perPerson: cedisText(q.perPersonPesewas) } : {}),
    ...(q.depositPesewas != null ? { payNow: cedisText(q.depositPesewas) } : {}),
    ...(q.balancePesewas ? { balance: cedisText(q.balancePesewas), balanceDue: q.balanceDueDate } : {}),
    hostPricesIt: d.hostPrices,
    ...(d.hostPrices && q.guests > d.quoteAboveGuests ? { whyHostPricesIt: `groups over ${d.quoteAboveGuests} are priced by the host` } : {}),
    canBook: q.bookable,
    cancellation: short(d.policy?.wording?.cancellation, 400)
  }
}

/** A refusal the model can read and pass on in its own words */
function refusal(e: unknown) {
  const err = e as { statusCode?: number, statusMessage?: string, data?: { unavailable?: string[] } }
  const why = err?.statusCode && err.statusCode < 500 ? (err.statusMessage ?? 'Not possible') : 'The site could not answer just now'
  return JSON.stringify({ refused: why, ...(err?.data?.unavailable?.length ? { notOffered: err.data.unavailable } : {}) })
}

async function priced(theme: string, p: { date: unknown, guests: unknown, nights?: unknown, stops: unknown }) {
  const parsed = planRequest.omit({ code: true, ref: true }).safeParse({
    theme,
    date: p.date,
    guests: p.guests,
    ...(p.nights !== undefined && p.nights !== null ? { nights: p.nights } : {}),
    stops: stopsFrom(p.stops)?.map(s => (s.day ? { product: s.product, day: s.day } : s.product))
  })
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: PLAN_REQUEST_HELP })
  return planDay(parsed.data)
}

/**
 * Runs one tool call. Never throws: a refusal becomes JSON the model reads
 * ({ refused }), so it can tell the guest plainly instead of guessing.
 */
export async function runConciergeTool(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  try {
    switch (name) {
      case 'list_occasions': {
        const { themes } = await v1Themes(ctx.origin)
        return JSON.stringify(themes.map(t => ({ slug: t.slug, name: t.name, bookable: t.status === 'bookable', tagline: t.tagline })))
      }
      case 'get_occasion': {
        const t = await v1ThemeBySlug(String(args.slug ?? ''), ctx.origin)
        return JSON.stringify({
          slug: t.slug,
          name: t.name,
          bookable: t.status === 'bookable',
          intro: short(t.intro, 400),
          groupSize: t.groupSize,
          usualStops: (t.stops ?? []).map(s => ({ product: s.product, name: s.label, ...(s.published ? { price: s.guestPricePesewas != null ? `${s.priceFrom ? 'from ' : ''}${cedisText(s.guestPricePesewas)} ${BASIS_WORDS[s.priceBasis ?? ''] ?? ''}`.trim() : 'priced for the group' } : { notOnSaleYet: true }) })),
          depositPercent: t.policy?.depositPercent ?? null,
          cancellation: short(t.policy?.cancellation, 400),
          weather: short(t.policy?.weather, 300),
          questions: (t.faqs ?? []).slice(0, 6).map(f => ({ q: f.question, a: short(f.answer, 300) }))
        })
      }
      case 'search_experiences': {
        const { experiences } = await v1Experiences(args.kind, ctx.origin)
        const found = searchExperiences(experiences, { query: args.query, limit: 10 })
        return JSON.stringify(found.map(e => ({
          slug: e.slug,
          name: e.name,
          kind: KIND_WORDS[e.kind] ?? e.kind,
          by: e.partner.name,
          price: e.guestPricePesewas != null ? `${e.priceFrom ? 'from ' : ''}${cedisText(e.guestPricePesewas)} ${BASIS_WORDS[e.priceBasis] ?? ''}`.trim() : 'priced for the group',
          booking: MODE_WORDS[e.bookingMode] ?? e.bookingMode,
          ...(e.durationMinutes ? { minutes: e.durationMinutes } : {}),
          ...(e.maxGuests ? { maxGuests: e.maxGuests } : {}),
          ...(e.adultsOnly != null ? { adultsOnly: e.adultsOnly, cots: e.cots } : {}),
          about: short(e.description, 160)
        })))
      }
      case 'get_experience': {
        const e = await v1ExperienceBySlug(String(args.slug ?? ''), ctx.origin)
        return JSON.stringify({
          slug: e.slug,
          name: e.name,
          by: e.partner.name,
          price: e.guestPricePesewas != null ? `${e.priceFrom ? 'from ' : ''}${cedisText(e.guestPricePesewas)} ${BASIS_WORDS[e.priceBasis] ?? ''}`.trim() : 'priced for the group',
          booking: MODE_WORDS[e.bookingMode] ?? e.bookingMode,
          ...(e.adultsOnly != null ? { adultsOnly: e.adultsOnly, cots: e.cots } : {}),
          included: e.included,
          notIncluded: e.excluded,
          meetingPoint: e.meetingPoint,
          about: short(e.description, 400),
          ...(e.nightRates ? { nightRates: { weekend: e.nightRates.weekend ? { nights: e.nightRates.weekend.nights, price: cedisText(e.nightRates.weekend.pricePesewas) } : null, peak: e.nightRates.peak ? { dates: e.nightRates.peak.dates, price: cedisText(e.nightRates.peak.pricePesewas) } : null } } : {}),
          schedule: e.schedule,
          triedBySenchi: e.trust?.triedOn ?? null
        })
      }
      case 'check_availability': {
        // Never more days than System → Concierge allows, whatever the model asked (#665)
        const days = availabilityDaysFor(args.days, ctx.availabilityDays)
        const a = await v1Availability({ product: args.product, date: args.date, days, guests: args.guests, nights: args.nights })
        return JSON.stringify({ product: a.product, guests: a.guests, days: a.days.map(d => ({ date: d.date, status: d.soldOut ? SOLD_OUT : AVAILABILITY_WORDS[d.availability] ?? d.availability, ...(d.minNights ? { minNights: d.minNights } : {}), ...(d.startTimes?.length ? { startTimes: d.startTimes } : {}), ...(d.fullTimes && d.availability !== 'full' ? { timesWithoutRoom: d.fullTimes } : {}), price: cedisText(d.amountPesewas) ?? 'to confirm' })) })
      }
      case 'price_plan': {
        const d = await priced(ctx.channel === 'whatsapp' ? String(args.occasion ?? '') : ctx.theme.slug, { date: args.date, guests: args.guests, nights: args.nights, stops: args.stops })
        return JSON.stringify(quoteForModel(d))
      }
      case 'change_plan': {
        const next: ConciergePlan = {
          date: typeof args.date === 'string' ? args.date : ctx.plan.date,
          guests: typeof args.guests === 'number' ? args.guests : ctx.plan.guests,
          nights: typeof args.nights === 'number' ? args.nights : ctx.plan.nights,
          stops: stopsFrom(args.stops) ?? ctx.plan.stops
        }
        if (!next.stops.length) return JSON.stringify({ refused: 'A plan needs at least one stop. Remove stops one at a time instead, or ask the guest which to keep.' })
        const d = await priced(ctx.theme.slug, next)
        // The plan the guest will see: only stops the engine priced or knows, with its names for them
        const labels = Object.fromEntries(d.quote.lines.map(l => [l.product, l.label]))
        ctx.plan = { date: d.quote.date, guests: d.quote.guests, ...(next.nights ? { nights: next.nights } : {}), stops: next.stops.filter(s => labels[s.product]) }
        ctx.effects.plan = { ...ctx.plan, labels }
        return JSON.stringify({ changed: true, nowOnScreen: quoteForModel(d) })
      }
      case 'plan_link': {
        const occasion = String(args.occasion ?? '')
        const d = await priced(occasion, { date: args.date, guests: args.guests, nights: args.nights, stops: args.stops })
        const kinds = new Map(d.quote.lines.map(l => [l.product, l.kind]))
        const url = planShareUrl(ctx.origin, d.theme.slug, (stopsFrom(args.stops) ?? []).filter(s => kinds.has(s.product)).map(s => ({ product: s.product, day: s.day, kind: kinds.get(s.product) as never })), { date: d.quote.date, guests: d.quote.guests, nights: typeof args.nights === 'number' ? args.nights : undefined })
        ctx.effects.link = { url, label: 'Open this plan' }
        return JSON.stringify({ linkShown: true, plan: quoteForModel(d) })
      }
      case 'ask_a_person':
        ctx.effects.person = true
        if (ctx.channel === 'whatsapp') return JSON.stringify({ passedOn: 'A person will answer in this chat. Say so in one sentence; don\'t promise when.' })
        return JSON.stringify({ shown: 'A button to ask a person on WhatsApp is under your reply.' })
      case 'not_understood':
        ctx.effects.notUnderstood = true
        return JSON.stringify({ noted: 'Ask the guest one short question about what they mean.' })
      default:
        return JSON.stringify({ refused: `There is no tool called ${name}.` })
    }
  }
  catch (e) {
    return refusal(e)
  }
}
