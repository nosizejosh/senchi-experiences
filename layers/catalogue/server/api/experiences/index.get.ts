/**
 * GET /api/experiences — public (#112). Published experiences for the home
 * page and the planner's swap and add sheets (#111): name, kind, partner,
 * guest price, duration, group limits and how it books. The same published-only
 * records as the sitemap (loadGeoRecords): no drafts, no placeholder
 * partners, no net rates, nothing about guests (D27, docs/code/22).
 */
export default defineEventHandler(async () => {
  const { experiences } = await loadGeoRecords()
  return experiences.map(e => ({
    slug: e.slug,
    name: e.name,
    kind: e.kind ?? null,
    partnerName: e.partnerName,
    guestPricePesewas: e.guestPricePesewas,
    priceBasis: e.priceBasis,
    durationMinutes: e.durationMinutes,
    minGuests: e.minGuests,
    maxGuests: e.maxGuests,
    bookingMode: e.bookingMode
  }))
})
