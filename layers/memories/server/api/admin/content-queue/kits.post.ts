import { requireFileAdmin } from '../../../../../files/server/utils/orgFiles'
import { z } from '../../../../../shared/app/utils/zod'
import { PICTURE_MADE } from '../../../../shared/utils/contentQueue'
import { contentFail, draftKit } from '../../../utils/contentQueue'

const body = z.object({ partner: z.uuid(), product: z.uuid(), photo: z.uuid(), made: z.enum(PICTURE_MADE) })

/** POST /api/admin/content-queue/kits — { partner, product, photo, made }: the desk writes a new partner's launch message, into the approvals inbox (#1101, D513). Sys-admins with two-step sign-in */
export default defineEventHandler(async (event) => {
  const me = await requireFileAdmin(event, { twoStep: true })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Choose the partner, what the kit is about, a picture, and whether AI was used.' })
  try { return await draftKit(b.data, me.id) }
  catch (err) { contentFail(err) }
})
