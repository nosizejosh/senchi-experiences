import { peekInvite } from '../../utils/memoryInvite'

/**
 * GET /api/album-invites/:token — the guest of honour's invite to the album
 * (#588, D258): their first name and the trip's name and look, for the page
 * /m/<token>. Spends nothing (a link preview may open it). 404 alike for a
 * used, ended, replaced or made-up invite and an album that isn't open.
 */
export default defineEventHandler(event => peekInvite(event))
