import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { huntCards } from '../../../../utils/huntData'

/** GET /api/admin/hunts/:id/cards — sys-admins only (#934): the word on each card and where it goes. The one place the words leave the server */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'That hunt isn\'t here any more.' })
  setHeader(event, 'cache-control', 'no-store')
  return await huntCards(id)
})
