import { and, asc, eq, inArray } from 'drizzle-orm'
import { organization, policyPreset, product, type theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { cleanThemeMedia } from '../../shared/utils/themeMedia'
import { safeTokens } from '../../shared/utils/themeSkin'

/**
 * Everything an occasion's page needs from one theme row (#25, #112): tokens,
 * wording, FAQs, and the bundle's stops with their partner and guest price
 * where the product is published. Used by the public GET /api/themes/:slug
 * and by System → Themes' draft preview (#124), which passes the draft laid
 * onto the live row, so the preview is the page guests would get.
 */
export type ThemePageRow = Pick<typeof theme.$inferSelect, 'slug' | 'name' | 'status' | 'bookingMode' | 'policyPresetSlug' | 'groupSize' | 'defaultBundle' | 'addOns' | 'upsell' | 'photoSet' | 'tokens' | 'content'>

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
      .select({ slug: product.slug, kind: product.kind, partnerName: organization.name, partnerSlug: organization.slug, guestPricePesewas: product.guestPricePesewas, priceBasis: product.priceBasis, durationMinutes: product.durationMinutes, photos: product.photos })
      .from(product)
      .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
      .where(and(inArray(product.slug, slugs), eq(product.status, 'published')))
      .orderBy(asc(product.createdAt))
    : []
  const bySlug = new Map<string, (typeof published)[number]>()
  for (const p of published) if (!bySlug.has(p.slug)) bySlug.set(p.slug, p)
  // What kind each stop is (a stay, a meal, a transfer), drafts included, so the
  // planner lays out the day right before partners are published (#164). The
  // kind is structural, like the stop's label; prices and partners stay hidden.
  const kinds = slugs.length
    ? await getAdminDB().select({ slug: product.slug, kind: product.kind }).from(product).where(inArray(product.slug, slugs)).orderBy(asc(product.createdAt))
    : []
  const kindOf = new Map<string, string>()
  for (const k of kinds) if (!kindOf.has(k.slug)) kindOf.set(k.slug, k.kind)

  return {
    slug: row.slug,
    name: row.name,
    status: row.status,
    bookingMode: row.bookingMode,
    policyPresetSlug: row.policyPresetSlug,
    policy: policy ?? null,
    groupSize: row.groupSize,
    bundle: bundleItems.map((item) => {
      const p = bySlug.get(item.product)
      return {
        product: item.product,
        label: item.label,
        booking: item.booking,
        kind: p?.kind ?? kindOf.get(item.product) ?? null,
        partnerName: p?.partnerName ?? null,
        partnerSlug: p?.partnerSlug ?? null,
        guestPricePesewas: p?.guestPricePesewas ?? null,
        priceBasis: p?.priceBasis ?? null,
        durationMinutes: p?.durationMinutes ?? null,
        // The cover of a published product (#193)
        photo: p?.photos?.[0] ?? null
      }
    }),
    addOns: row.addOns,
    upsell: row.upsell,
    photoSet: row.photoSet,
    // The hero's photo and clip (#113), checked; none means the drawn postcard
    media: cleanThemeMedia((row.content as Record<string, unknown> | null)?.media),
    tokens: safeTokens(row.tokens),
    content: row.content
  }
}
