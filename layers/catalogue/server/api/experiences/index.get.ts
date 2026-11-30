/**
 * GET /api/experiences — public (#112). Published experiences for the home
 * page: name, partner, guest price and duration. The same published-only
 * records as the sitemap (loadGeoRecords): no drafts, no placeholder
 * partners, no net rates, nothing about guests (D27, docs/code/22).
 */
export default defineEventHandler(async () => {
  const { experiences } = await loadGeoRecords()
  return experiences.map(e => ({
    slug: e.slug,
    name: e.name,
    partnerName: e.partnerName,
    guestPricePesewas: e.guestPricePesewas,
    priceBasis: e.priceBasis,
    durationMinutes: e.durationMinutes
  }))
})
