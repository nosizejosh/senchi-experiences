import { z } from '../../../../../shared/app/utils/zod'
import { getAuthSession } from '~~/server/utils/auth'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { signAgreement } from '../../../utils/agreementSign'

/** POST /api/agreement/:token/sign — the partner signs (#1105, D505): their name, each line of the schedule ticked, and the code from their own phone. 20 an hour per address, and five tries a code */
const body = z.object({ name: z.string().max(200), ticked: z.array(z.string().max(40)).max(40), code: z.string().regex(/^\d{6}$/), on: z.enum(['scout', 'own']) }).strict()
export default defineEventHandler(async (event) => {
  if (!allowRequest(`agreement-sign:${clientIp(event)}`, 20, 3_600_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries from here. Please try again in an hour.' })
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Type your name and the six numbers we texted you.', data: { reason: 'code' } })
  // Somebody of ours signed in on this phone: it isn't the partner's, whatever the page says
  const staff = !!(await getAuthSession(event).catch(() => null))?.user
  return await signAgreement(String(getRouterParam(event, 'token') ?? ''), { ...input.data, on: staff ? 'scout' : input.data.on })
})
