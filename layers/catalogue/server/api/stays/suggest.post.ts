import { suggestFor } from '../../utils/staySuggestRequest'

/**
 * POST /api/stays/suggest — the same as the GET for someone booking through a
 * company's link (#641, D285): the body adds `company`, the link's token, so
 * the stays on its rate card are ranked and priced at the card. 410 when the
 * link has ended.
 */
export default defineEventHandler(async event => suggestFor(event, await readBody(event).catch(() => null), true))
