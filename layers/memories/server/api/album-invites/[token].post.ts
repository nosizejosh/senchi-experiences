import { redeemInvite } from '../../utils/memoryInvite'

/**
 * POST /api/album-invites/:token — Open the album (#588, D258): spends the
 * invite on this phone and answers { code, key, keptUntil }, with the album's
 * HttpOnly cookies set (D241). The page keeps the key on the phone and opens
 * /g/<code>/memories. 404 alike for anything that isn't a live invite.
 */
export default defineEventHandler(event => redeemInvite(event))
