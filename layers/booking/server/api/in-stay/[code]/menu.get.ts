import { checkOrderPayments, stayMenu } from '../../../utils/inStayOrders'
import { stayOfRequest } from '../../../utils/inStayRoute'

/**
 * GET /api/in-stay/:code/menu — with a phone's pass in `x-stay-pass` (#66,
 * D309, D310): what can be ordered, for which times, at the server's prices,
 * and this stay's orders with the host's last tap. The guest's first name
 * only; no contact, partner rate or booking total. `check=1` (back from
 * Paystack) asks Paystack about open order payments; only the server's own
 * check marks anything paid. 120 a minute per address.
 */
export default defineEventHandler(async (event) => {
  const { unit, stay } = await stayOfRequest(event, { key: 'menu', max: 120 })
  if (getQuery(event).check === '1') await checkOrderPayments(stay.b.id)
  return await stayMenu(unit, stay)
})
