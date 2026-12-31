import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { followPartner, hostGate } from '../../../../../../utils/hostGate'

/** DELETE /api/host/:slug/products/:id/gate?seen=… — the product follows its partner's gate again (#1307, D484): the host's owners and admins, with the version the page showed */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const seen = Number(getQuery(event).seen)
  if (!Number.isInteger(seen)) throw createError({ statusCode: 400, statusMessage: 'Reload the page and try again.' })
  await followPartner(org.id, id, seen, user.id)
  return await hostGate(org.id, id)
})
