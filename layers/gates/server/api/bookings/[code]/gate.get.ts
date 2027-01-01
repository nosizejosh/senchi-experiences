import { answerRides } from '../../../utils/rideAnswer'

/** GET /api/bookings/:code/gate?token=… — public with the booking's signed token (#1307, D484): its rides still to come and the gate the guest has pinned for each. 60 a minute per address */
export default defineEventHandler(async event => await answerRides(event, getQuery(event).token))
