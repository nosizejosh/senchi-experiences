import { stayUnitOf } from '../../../utils/inStayRoute'

/**
 * GET /api/in-stay/:code — public by design (#66, D284): which flat a QR card
 * is for. The flat's label and the host's name, which the card itself prints;
 * never who is staying or whether anyone is. 60 a minute per address.
 */
export default defineEventHandler(async (event) => {
  const unit = await stayUnitOf(event, { key: 'card', max: 60 })
  return { unit: unit.label, host: unit.hostName }
})
