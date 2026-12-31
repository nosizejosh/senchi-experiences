import { UUID } from '../../../../../catalogue/server/utils/hostCatalogue'
import { readGateInput } from '../../../utils/gateInput'
import { saveGate } from '../../../utils/gates'
import { answerRides, theirRide } from '../../../utils/rideAnswer'

/** POST /api/bookings/:code/gate?token=…&line=… — the guest pins where the car finds them (#1307, D484), for one ride still to come on their own booking. The token is checked before the photo is read */
export default defineEventHandler(async (event) => {
  const { token, line } = getQuery(event)
  const ride = await theirRide(event, token, UUID.test(String(line)) ? String(line) : '')
  await saveGate({ kind: 'guest', organizationId: ride.organizationId, bookingLineId: ride.lineId }, await readGateInput(event), { as: 'guest', userId: null })
  return await answerRides(event, token)
})
