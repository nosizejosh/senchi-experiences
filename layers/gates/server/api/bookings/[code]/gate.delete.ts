import { removeGuestGate } from '../../../utils/guestGate'
import { answerRides, theirRide } from '../../../utils/rideAnswer'

/** DELETE /api/bookings/:code/gate?token=…&line=… — the guest takes their own gate off (#1307): it, its photo and its link go at once */
export default defineEventHandler(async (event) => {
  const { token, line } = getQuery(event)
  const ride = await theirRide(event, token, String(line ?? ''))
  await removeGuestGate(ride.lineId)
  return await answerRides(event, token)
})
