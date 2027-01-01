import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import { organization, partnerProfile, policyPreset, product, type theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { cleanThemeMedia } from '../../shared/utils/themeMedia'
import { safeTokens } from '../../shared/utils/themeSkin'
import { ticketBadges, trustFacts } from '../../../catalogue/shared/utils/trust'
import { priceVaries } from '../../../catalogue/shared/utils/stayRates'
import { keptChecks } from '../../../catalogue/server/utils/partnerChecks'
import { instantPaused } from '../../../catalogue/server/utils/instantPause'
import { modeNow } from '../../../catalogue/shared/utils/instantPause'
import { townOf } from '../../../catalogue/server/utils/townOf'
import { ROAD_RULES } from '../../../catalogue/shared/utils/plannerRules'
import { rulesNow } from '~~/server/utils/ruleSettings'

/**
 * Everything an occasion's page needs from one theme row (#25, #112): tokens,
 * wording, FAQs, and the bundle's stops with their partner and guest price
 * where the product is published. Used by the public GET /api/themes/:slug
 * and by System → Themes' draft preview (#124), which passes the draft laid
 * onto the live row, so the preview is the page guests would get.
 */
export type ThemePageRow = Pick<typeof theme.$inferSelect, 'slug' | 'name' | 'status' | 'bookingMode' | 'policyPresetSlug' | 'startDay' | 'groupSize' | 'defaultBundle' | 'addOns' | 'upsell' | 'photoSet' | 'tokens' | 'content'>

export async function buildThemePage(row: ThemePageRow) {
  // The policy the theme sells under, as guests read it (PRD Policies)
  const [policy] = row.policyPresetSlug
    ? await getAdminDB().select({ name: policyPreset.name, depositPercent: policyPreset.depositPercent, wording: policyPreset.wording })
      .from(policyPreset).where(eq(policyPreset.slug, row.policyPresetSlug)).limit(1)
    : []

  // Who runs each stop and its guest price, from published products only (#112).
  // The guest price is the pricing engine's, stored on the product (D35); a
  // stop whose product is a draft or a placeholder shows its label alone.
  const bundleItems = row.defaultBundle ?? []
  const slugs = [...new Set(bundleItems.map(i => i.product))]
  const published = slugs.length
    ? await getAdminDB()
      .select({
        slug: product.slug, kind: product.kind, partnerName: organization.name, partnerSlug: organization.slug, guestPricePesewas: product.guestPricePesewas, tripPriced: product.tripPriced, weekendGuestPricePesewas: product.weekendGuestPricePesewas, peakGuestPricePesewas: product.peakGuestPricePesewas, peakDates: product.peakDates, priceBasis: product.priceBasis, durationMinutes: product.durationMinutes, photos: product.photos, lat: product.lat, lng: product.lng,
        // The trust layer on each ticket (#136)
        hostId: product.organizationId, supplierId: product.supplierOrganizationId, testedOn: product.testedOn, needsLicence: product.needsLicence, requiredChecks: product.requiredChecks, partnerType: partnerProfile.partnerType,
        // Its partner's instant booking is paused (#1089, D450)
        instantPaused
      })
      .from(product)
      .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
      .leftJoin(partnerProfile, eq(partnerProfile.organizationId, product.supplierOrganizationId))
      .where(and(inArray(product.slug, slugs), and(eq(product.status, 'published'), ne(product.inStay, 'only'))))
      .orderBy(asc(product.createdAt))
    : []
  const bySlug = new Map<string, (typeof published)[number]>()
  for (const p of published) if (!bySlug.has(p.slug)) bySlug.set(p.slug, p)
  // What each ticket can say about who runs it (#136, D166): the partner's checks in date, kept by the product's host
  const today = new Date().toISOString().slice(0, 10)
  const trustOf = new Map<string, ReturnType<typeof trustFacts>>()
  const hosts = new Map<string, string[]>()
  for (const p of bySlug.values()) hosts.set(p.hostId, [...(hosts.get(p.hostId) ?? []), p.supplierId])
  for (const [hostId, suppliers] of hosts) {
    const kept = await keptChecks(hostId, suppliers)
    for (const p of bySlug.values()) {
      if (p.hostId !== hostId) continue
      trustOf.set(p.slug, trustFacts({ testedOn: p.testedOn, needsLicence: p.needsLicence, requiredChecks: p.requiredChecks, checks: kept.get(p.supplierId) ?? [], kind: p.kind, partnerType: p.partnerType }, today))
    }
  }
  // What kind each stop is (a stay, a meal, a transfer), drafts included, so the
  // planner lays out the day right before partners are published (#164). The
  // kind is structural, like the stop's label; prices and partners stay hidden.
  const kinds = slugs.length
    ? await getAdminDB().select({ slug: product.slug, kind: product.kind }).from(product).where(inArray(product.slug, slugs)).orderBy(asc(product.createdAt))
    : []
  const kindOf = new Map<string, string>()
  for (const k of kinds) if (!kindOf.has(k.slug)) kindOf.set(k.slug, k.kind)

  // An add-on is named only once someone sells it: the API never offers one still waiting for a partner (#94)
  const sold = row.addOns?.length
    ? new Set((await getAdminDB().select({ slug: product.slug }).from(product).where(and(inArray(product.slug, row.addOns), eq(product.status, 'published')))).map(p => p.slug))
    : new Set<string>()

  const road = await rulesNow(ROAD_RULES)
  return {
    slug: row.slug,
    name: row.name,
    status: row.status,
    // One stop on request, with its partner's instant booking paused, and the occasion isn't all instant (#1089)
    bookingMode: row.bookingMode === 'instant' && [...bySlug.values()].some(p => p.instantPaused) ? 'mixed' : row.bookingMode,
    policyPresetSlug: row.policyPresetSlug,
    policy: policy ?? null,
    /** The weekday its plans start on when the guest hasn't chosen (#679, D294) */
    startDay: row.startDay,
    groupSize: row.groupSize,
    bundle: bundleItems.map((item) => {
      const p = bySlug.get(item.product)
      return {
        product: item.product,
        label: item.label,
        booking: modeNow(item.booking, p?.instantPaused),
        kind: p?.kind ?? kindOf.get(item.product) ?? null,
        partnerName: p?.partnerName ?? null,
        partnerSlug: p?.partnerSlug ?? null,
        // The host's own stop names the host without a link (#750)
        ownProduct: !!p && p.hostId === p.supplierId,
        guestPricePesewas: p?.guestPricePesewas ?? null,
        priceBasis: p?.priceBasis ?? null,
        // A stay whose weekend or peak nights cost more: "from" (#209)
        priceFrom: !!p && priceVaries(p),
        durationMinutes: p?.durationMinutes ?? null,
        // Where a published stop is, so the planner's first page has the drive and the towns (#1270, D470)
        place: p?.lat != null && p?.lng != null ? { lat: p.lat, lng: p.lng } : null,
        town: p ? townOf(p, road) : null,
        // The cover of a published product (#193)
        photo: p?.photos?.[0] ?? null,
        // Up to three short facts on file and the safety note's setting (#136)
        badges: trustOf.has(item.product) ? ticketBadges(trustOf.get(item.product)!) : [],
        safety: trustOf.get(item.product)?.safety ?? null
      }
    }),
    addOns: (row.addOns ?? []).filter(a => sold.has(a)),
    upsell: row.upsell,
    photoSet: row.photoSet,
    // The hero's photo and clip (#113), checked; none means the drawn postcard
    media: cleanThemeMedia((row.content as Record<string, unknown> | null)?.media),
    tokens: safeTokens(row.tokens),
    content: row.content
  }
}
