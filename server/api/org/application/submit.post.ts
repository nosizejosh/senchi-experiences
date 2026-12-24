import { z } from 'zod'
import { submitApplication } from '../../../utils/orgApplications'
import { requireOrgAccess } from '../../../utils/orgKinds'

/** `declare`: the person says what they wrote is true and that they may act for the business */
const body = z.object({ slug: z.string().min(1).max(80), declare: z.literal(true) })

/**
 * POST /api/org/application/submit — the business sends its saved application
 * to 82Brands (#68, D291). Its owners and admins; 422 with what is missing;
 * 409 when it is already sent or decided. 82Brands is told by email.
 */
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Tick that what you wrote is true and that you may act for this business' })
  const { user, org, role } = await requireOrgAccess(event, parsed.data.slug)
  if (role !== 'owner' && role !== 'admin') throw createError({ statusCode: 403, statusMessage: 'Only this organisation\'s owners and admins can send its application' })
  return await submitApplication(org, user.id)
})
