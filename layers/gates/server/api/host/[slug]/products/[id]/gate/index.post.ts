import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { readGateInput } from '../../../../../../utils/gateInput'
import { hostGate, hostMeets, saveHostGate } from '../../../../../../utils/hostGate'

/** POST /api/host/:slug/products/:id/gate — the host says where guests meet for this product (#1307, D484): its owners and admins, with the version the page showed. A partner's own gate is never changed here: this product gets one of its own */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  await hostMeets(org.id, id)
  await saveHostGate(org.id, id, await readGateInput(event), user.id)
  return await hostGate(org.id, id)
})
