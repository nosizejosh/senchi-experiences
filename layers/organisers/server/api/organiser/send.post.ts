import { requireAuth } from '~~/server/utils/auth'
import { ORGANISER_AGREEMENT } from '../../../shared/utils/organisers'
import { organisersOn, sendOrganiser } from '../../utils/organiserData'

/**
 * POST /api/organiser/send — sends the page to 82Brands (#892, D415):
 * { agreed: the agreement's version they read }. 422 with what is missing;
 * 409 when it was sent already.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  setHeader(event, 'cache-control', 'private, no-store')
  if (!await organisersOn()) throw createError({ statusCode: 403, statusMessage: 'Organisers aren\'t open yet.' })
  const b = await readBody<{ agreed?: unknown }>(event).catch(() => null)
  if (b?.agreed !== ORGANISER_AGREEMENT) throw createError({ statusCode: 400, statusMessage: b?.agreed ? 'The agreement has changed. Reload the page and read it again.' : 'Read the organiser agreement and tick that you have.' })
  return await sendOrganiser(user.id)
})
