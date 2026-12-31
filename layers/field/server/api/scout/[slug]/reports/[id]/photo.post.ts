import { allowRequest } from '~~/server/utils/rateLimit'
import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { readOnePhoto } from '../../../../../../../files/server/utils/photoUpload'
import { FIELD_PHOTO_MAX_BYTES, FIELD_PHOTO_WORDS } from '../../../../../../../files/shared/utils/fieldPhoto'
import { addReportPhoto } from '../../../../../utils/fieldReportPhotos'
import { fieldHome } from '../../../../../utils/fieldReports'
import { requireScout } from '../../../../../utils/scoutAccess'

/** POST /api/scout/:slug/reports/:id/photo — the picture of a report of theirs (#1108): multipart, the photo and the phone's `id` for it. One a report; drawn again before it is kept */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const report = routeId(event)
  if (!allowRequest(`scout-report-photo:${user.id}`, 60, 600_000)) throw createError({ statusCode: 429, statusMessage: 'That\'s a lot of photos at once. The rest go in a few minutes.' })
  const bytes = await readOnePhoto(event, FIELD_PHOTO_MAX_BYTES, FIELD_PHOTO_WORDS)
  const id = z.uuid().safeParse(((await readMultipartFormData(event)) ?? []).find(p => p.name === 'id' && !p.filename)?.data.toString('utf8'))
  if (!id.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Add the photo again.' })
  const me = { orgId: org.id, userId: user.id }
  await addReportPhoto(me, report, id.data, async () => bytes)
  return await fieldHome(me)
})
