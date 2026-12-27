import { z } from '../../../../shared/app/utils/zod'
import { requireAuth } from '~~/server/utils/auth'
import { allowRequest } from '~~/server/utils/rateLimit'
import { organisersOn, saveOrganiser } from '../../utils/organiserData'

const body = z.object({
  name: z.string().max(100),
  line: z.string().max(400).nullable(),
  takes: z.array(z.string().max(20)).max(12),
  phone: z.string().max(24).nullable(),
  licence: z.enum(['have', 'applied', 'none']).nullable()
})

/**
 * PUT /api/organiser/me — saves an organiser's page, finished or not (#892,
 * D415): signed in, their own only. The first save makes the account. Once
 * approved only the line and who they take out change. 30 a minute.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  setHeader(event, 'cache-control', 'private, no-store')
  if (!await organisersOn()) throw createError({ statusCode: 403, statusMessage: 'Organisers aren\'t open yet.' })
  if (!allowRequest(`organiser-save:${user.id}`, 30, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Slow down a little and try again.' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Check the form and try again.' })
  return await saveOrganiser(user.id, parsed.data)
})
