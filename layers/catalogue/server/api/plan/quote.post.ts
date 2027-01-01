import { guestTaxes } from '../../../shared/utils/tax'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { PLAN_REQUEST_HELP, planDay, planRequest } from '../../utils/planQuote'
import { vehicleChoices } from '../../utils/vehicleChoices'

/**
 * POST /api/plan/quote — public (#111, D39). Prices an occasion's day for a
 * group on a date: { theme, date, guests, nights?, stops? }. `stops` is the
 * guest's own day (shape it, D40): product slugs in order, each one either
 * on the occasion's day or a published product; anything else is refused.
 * On a trip with nights, a stop may be { product, day }: day 0 is the
 * arrival day, `nights` the day you leave, and each stop is checked on its
 * own day's date (#201). A stop may also say how many of the group it is
 * for, { product, guests }, so two units put together are priced for their
 * own share (#207). Everything that sets an
 * amount (prices, seats, schedules, the deposit) is read from the database;
 * the request only says which occasion, when and how many. Published
 * products only: a draft or placeholder stop is "to confirm" with no price,
 * and the response never carries net rates, markups or partner contacts.
 * Nothing is held or booked here. The pricing itself is `planDay()`, which
 * booking submit (#35) uses too. `code` is an offer code (#275, D100): when it
 * applies, `discountPesewas` comes off the total and the deposit follows;
 * `promo` says whether it applied, how many uses are left, or why not.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`quote:${clientIp(event)}`, 60, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const parsed = planRequest.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: PLAN_REQUEST_HELP })

  const plan = await planDay(parsed.data, {}, { address: clientIp(event) })
  const { theme, policy, quote, products, promo, taxes, taxSettings, company, hostPrices, quoteAboveGuests, trips } = plan
  const vehicles = await vehicleChoices(parsed.data, plan, clientIp(event))
  setHeader(event, 'cache-control', 'no-store')
  // The terms the money follows (#32): deposit and when the balance is due
  return { theme: theme.slug, currency: 'GHS', policy: policy ? { slug: policy.slug, name: policy.name, depositPercent: policy.depositPercent, balanceDaysBefore: policy.balanceDaysBefore, refundTiers: policy.refundTiers, cancellation: policy.wording.cancellation ?? null } : null, ownTerms: quote.lines.flatMap(l => products.get(l.product)?.ownTerms ? [{ product: l.product, label: l.label, refundTiers: products.get(l.product)!.ownTerms! }] : []), ...quote, promo: promo && (promo.ok ? { code: promo.code, label: promo.label, applied: promo.applied, discountPesewas: quote.discountPesewas, left: promo.left, message: promo.message, ...(promo.founding ? { asks: promo.founding.asks } : {}) } : { code: promo.code, applied: false, reason: promo.reason, message: promo.message }),
    /** The host prices it first: booking sends a request and holds nothing; and the largest group its host takes without asking (#674) */
    hostPrices, quoteAboveGuests,
    // The taxes in the total, as guests may see them (#549, D215): null while none are on
    taxes: guestTaxes(taxes, taxSettings.show),
    /** For a ride with several, every vehicle and its price, by the stop it would replace (#1083, D419) */
    ...(Object.keys(vehicles).length ? { vehicles } : {}),
    /** A ride priced by the trip (#1121, D531): where it goes, about how far, and our estimate of the fuel a guest buys on a day's hire, a car. An estimate: it is in no total here and nobody is charged it (D532) */
    ...(trips.size ? { trips: Object.fromEntries([...trips].map(([slug, t]) => [slug, { from: t.from.name, to: t.to.name, km: Math.round(t.roads.trip), minutes: t.roads.minutes.trip, waitHours: t.waitHours, fuelEstimatePesewas: t.fuelPesewas }])) } : {}),
    /** Booking through a company's link (#585, D256): its name only */
    company: company ? { name: company.name, carded: company.carded } : null }
})
