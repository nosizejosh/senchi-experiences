import { suggestFor } from '../../utils/staySuggestRequest'

/**
 * GET /api/stays/suggest?date=&nights=&guests=&occasion=&spend=&feel= — public
 * (#207, D46). The published stays that can sleep the group on every night,
 * ranked for the occasion and what the guest asked for (spend: light, middle
 * or treat; feel: quiet or lively), with units at one place put together when
 * no single stay sleeps everyone. Each option is priced by the quote engine
 * (D39) for its own share of the group. No net rates, markups, contacts or
 * guest data; nothing is held.
 */
export default defineEventHandler(event => suggestFor(event, getQuery(event), false))
