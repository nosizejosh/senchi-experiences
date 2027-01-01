import { getTaxSettings } from '../../../../utils/taxSettings'
import { taxesFor } from '../../../../../shared/utils/tax'
import { and, asc, eq, ne } from 'drizzle-orm'
import { organization, partnerProfile, partnership, product, scheduleException, scheduleRule, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { REMINDER_RULES } from '~~/layers/booking/shared/utils/reminderRules'
import { PERCENT_RULES } from '../../../../../shared/utils/percentRules'

import { bookableThemesWith } from '../../../../../../themes/server/utils/themeAdmin'
import { agreedPrices } from '../../../../../../booking/server/utils/rateCards'
import { feeRate, PAYSTACK_RULES } from '../../../../../../booking/shared/utils/termsFeesRules'

/** GET /api/host/:slug/products/:id — one product with its schedule, publishing checks (#28), the bookable themes whose bundle names it (#428) and the partner's checks on file (#136) */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireHostAccess(event)
  const id = routeId(event)
  const db = getAdminDB()
  const [p] = await db.select().from(product).where(and(eq(product.id, id), eq(product.organizationId, org.id))).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Product not found' })

  const [supplier] = await db.select({ name: organization.name, slug: organization.slug, partnerType: partnerProfile.partnerType }).from(organization)
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, organization.id)).where(eq(organization.id, p.supplierOrganizationId)).limit(1)
  const [deal] = p.partnershipId
    ? await db.select({ id: partnership.id, rateBasis: partnership.rateBasis, commissionPercent: partnership.commissionPercent, status: partnership.status, cancellationScale: partnership.cancellationScale })
      .from(partnership).where(eq(partnership.id, p.partnershipId)).limit(1)
    : []
  const rules = await db.select().from(scheduleRule).where(eq(scheduleRule.productId, p.id)).orderBy(asc(scheduleRule.validFrom))
  const exceptions = await db.select().from(scheduleException).where(eq(scheduleException.productId, p.id)).orderBy(asc(scheduleException.onDate))

  // Who a stay suits (#208, D263): every occasion to pick from, and the together keys the same supplier's other stays use (a key joins one supplier's units only)
  const stay = p.kind === 'stay_night'
  const occasions = stay
    ? await db.select({ slug: theme.slug, name: theme.name, status: theme.status }).from(theme).orderBy(asc(theme.sortOrder), asc(theme.name))
    : []
  const others = stay
    ? await db.select({ id: product.id, name: product.name, fit: product.stayFit, priceBasis: product.priceBasis, partOf: product.partOfProductId }).from(product)
      .where(and(eq(product.organizationId, org.id), eq(product.supplierOrganizationId, p.supplierOrganizationId), eq(product.kind, 'stay_night'), ne(product.id, p.id))).orderBy(asc(product.name))
    : []
  const parts = others.filter(o => o.partOf === p.id).map(o => ({ id: o.id, name: o.name }))
  const together = new Map<string, string[]>()
  for (const o of others) if (o.fit?.together) together.set(o.fit.together, [...(together.get(o.fit.together) ?? []), o.name])

  const rateBasis = deal?.rateBasis ?? 'net_rate'
  const kindTaxes = taxesFor(p.kind, (await getTaxSettings()).settings)
  const fee = feeRate(await rulesNow(PAYSTACK_RULES))
  // The partner's checks this host keeps (#136): each kind's latest expiry and status, for the picker
  const today = ghanaToday()
  const { checkWarnDays } = await rulesNow(REMINDER_RULES)
  const kept = p.partnershipId ? (await keptChecks(org.id, [p.supplierOrganizationId])).get(p.supplierOrganizationId) ?? [] : []
  const latest = latestByKind(kept)
  const fleetCarCount = p.kind === 'transfer' && p.priceBasis === 'car' ? await fleetCarsFor(db, p) : 0
  /** Priced by the trip while that isn't sold (#1121, D531) */
  const tripsOff = p.tripPriced && p.status !== 'published' && (await rulesNow(RIDE_RULES)).sellTrips !== 'yes'
  return {
    canEdit,
    product: p,
    supplier,
    partnership: deal ?? null,
    rateBasis,
    margin: marginPesewas({ rateBasis, netRatePesewas: p.netRatePesewas, publicPricePesewas: p.publicPricePesewas, markupPercent: p.markupPercent, commissionPercent: deal?.commissionPercent }, kindTaxes, fee),
    /** How far a markup and what a partner keeps can go (#1084) */
    percents: await rulesNow(PERCENT_RULES),
    /** Paystack's fee as a fraction, from System → Payments (#659): the price preview grosses it in as saving will */
    feeRate: fee,
    /** The taxes on this kind of item while they're on (#549, D215): the price preview splits them out */
    taxes: kindTaxes,
    blockers: [...publishBlockers({ ...p, licenceOnFile: true, partnershipStatus: deal?.status ?? null }), ...(p.partnershipId ? checkBlockers(p, kept, today) : ownProductProblems(p)), ...(p.fromFleet && !fleetCarCount ? [NO_CARS] : []), ...(tripsOff ? [TRIPS_OFF] : []), ...(p.status === 'published' ? [] : (await agreementBlocks([p])).values())],
    /** The supplier's cars of this vehicle and size that can go today (#1118) */
    fleetCars: fleetCarCount,
    checks: CHECK_KIND_KEYS.map(k => ({ kind: k, label: CHECK_KINDS[k].label, expiresOn: latest.get(k) ?? null, status: checkStatus(latest.get(k), today, checkWarnDays) })),
    /** What its price was, who changed it and why (#710) */
    priceHistory: await priceHistory(p.id),
    /** The companies' cards that price it, today or later (#920, D411): a new unit changes what they agreed too */
    agreedPrices: await agreedPrices(db, p.id),
    rules,
    exceptions,
    /** Stays (#208): the occasions it may suit, hidden ones included, and the together keys the same supplier's other stays use, with those stays */
    occasions,
    /** The space it shares (#274, D314): the stays it could be part of (none once it has parts), and its own parts */
    wholes: parts.length ? [] : others.filter(o => o.priceBasis === 'night' && !o.partOf).map(o => ({ id: o.id, name: o.name })),
    parts,
    togetherKeys: [...together].map(([key, stays]) => ({ key, stays })),
    /** Unpublishing it leaves these bookable occasions with an unpriced stop (#428, D135) */
    bookableThemes: await bookableThemesWith(p.slug, p.id)
  }
})
