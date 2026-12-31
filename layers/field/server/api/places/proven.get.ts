import { provenPlaces } from '../../utils/starter'

/**
 * GET /api/places/proven — public by design (#1306, D483): the places our
 * scouts stood at, for the phone to search as a guest types where they start.
 * A name, what it is and a pin; never a starter place, a prospect, an atlas
 * entry, who proved it or when. The whole list, so nothing typed is sent.
 */
export default defineCachedEventHandler(async () => ({ places: await provenPlaces() }), { maxAge: 60, swr: false, name: 'proven-places', getKey: () => 'all' })
