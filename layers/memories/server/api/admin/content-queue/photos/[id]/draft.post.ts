import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireFileAdmin } from '../../../../../../../files/server/utils/orgFiles'
import { z } from '../../../../../../../shared/app/utils/zod'
import { PICTURE_MADE } from '../../../../../../shared/utils/contentQueue'
import { contentFail, draftPhoto } from '../../../../../utils/contentQueue'

const body = z.object({ shows: z.string().max(1000), people: z.enum(['none', 'agreed']), peopleWhere: z.string().max(500).optional(), made: z.enum(PICTURE_MADE) })

/** POST /api/admin/content-queue/photos/:id/draft — { shows, people, peopleWhere?, made }: the desk writes the words for an allowed photo, into the approvals inbox. Sys-admins with two-step sign-in */
export default defineEventHandler(async (event) => {
  const me = await requireFileAdmin(event, { twoStep: true })
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say what is in the picture, who can be recognised in it, and whether AI was used.' })
  try { return await draftPhoto(id, b.data, me.id) }
  catch (err) { contentFail(err) }
})
