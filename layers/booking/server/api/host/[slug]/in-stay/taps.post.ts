import { z } from '../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { applyTaps, type TapIn } from '../../../../utils/inStayHost'

const uuid = z.string().uuid()
const at = z.string().datetime()
const body = z.object({
  /** Whose taps the phone says these are: someone else signed in on it since sends none of them */
  user: uuid,
  taps: z.array(z.union([
    z.object({ id: uuid, kind: z.enum(['seen', 'on_way', 'done']), item: uuid, at, moved: z.string().max(40).nullable().optional() }).strict(),
    z.object({ id: uuid, kind: z.enum(['arrived', 'left']), line: uuid, at }).strict()
  ])).min(1).max(100)
}).strict()

/**
 * POST /api/host/:slug/in-stay/taps — the host's members, or a sys-admin
 * (#66, D311): the host app's taps, sent now or when the signal returned.
 * Each has the phone's own id, so a repeat counts once, and the answer says
 * for each whether it counted. Nothing here moves money or tells anyone.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Those taps can\'t be read' })
  if (parsed.data.user !== access.user.id) throw createError({ statusCode: 409, statusMessage: 'Someone else is signed in on this phone' })
  return { results: await applyTaps(access.org.id, parsed.data.taps as TapIn[], access.user.id) }
})
