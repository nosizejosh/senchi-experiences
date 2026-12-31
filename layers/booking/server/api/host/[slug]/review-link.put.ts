import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { z } from '../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../catalogue/server/utils/hostCatalogue'
import { saveHostLink } from '../../../utils/reviewReplyLink'
import { requireTwoStep } from '../../../utils/twoStep'

const body = z.object({ url: z.string().max(600).nullable(), reason: z.string().max(400), basedOn: z.string().max(40).nullable() })

/**
 * PUT /api/host/:slug/review-link — the Google page a host's guests are sent
 * to (#1098, D492), or none. Its owner or a sys-admin, with two-step sign-in,
 * a reason and the version read (409). Only Google's own addresses (422)
 */
export default defineEventHandler(async (event) => {
  const { org, user, role } = await requireHostAccess(event)
  if (!isSystemAdmin((user as { role?: string | null }).role) && role !== 'owner') throw createError({ statusCode: 403, statusMessage: 'Only the owner can change this link' })
  await requireTwoStep(user.id, 'change this link')
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the link, or none, and why.' })
  return saveHostLink(org.id, b.data, user.id)
})
