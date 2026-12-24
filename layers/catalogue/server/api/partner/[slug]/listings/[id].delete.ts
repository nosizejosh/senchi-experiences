/** DELETE /api/partner/:slug/listings/:id — throw away one the host isn't reading and hasn't accepted (#138). Never a product */
export default defineEventHandler(async (event) => {
  const { org } = await requireListingAccess(event, { write: true })
  await deleteListing(org.id, routeId(event))
  return { ok: true }
})
