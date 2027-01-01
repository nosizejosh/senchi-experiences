/** GET /api/org/vehicles?slug= — an owner's cars, with their plates, papers, what guests can choose, and the lists its form picks from (#1118, D527). Its members and sys-admins */
export default defineEventHandler(async (event) => {
  const { org, canEdit, canPaper, applicant } = await requireFleet(event)
  return { canEdit, canPaper, applying: applicant?.status ?? null, ...await fleetView(org, applicant?.homeArea) }
})
