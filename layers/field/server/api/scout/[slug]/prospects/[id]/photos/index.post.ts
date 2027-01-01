import { allowRequest } from '~~/server/utils/rateLimit'
import { z } from '../../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { readOnePhoto } from '../../../../../../../../files/server/utils/photoUpload'
import { FIELD_PHOTO_MAX_BYTES, FIELD_PHOTO_WORDS } from '../../../../../../../../files/shared/utils/fieldPhoto'
import { PHOTO_KINDS, type FieldPhotoKind } from '../../../../../../../shared/utils/packs'
import { addFieldPhoto } from '../../../../../../utils/packs'
import { requireScout } from '../../../../../../utils/scoutAccess'

/**
 * POST /api/scout/:slug/prospects/:id/photos — one photo of a prospect or of
 * its papers (#1103, D444): multipart, the photo, the phone's `id` for it,
 * its `kind`, who took it (empty: the scout) and whether the phone's app had
 * the privacy notice that lets an AI read a paper (`told`, 1, D489) and the host
 * keep a copy of it (2, #1346). In the form, never the
 * address: a person's name doesn't belong in a log.
 */
const about = z.object({ id: z.uuid(), kind: z.enum(Object.keys(PHOTO_KINDS) as [FieldPhotoKind]), takenBy: z.string().max(400).optional(), told: z.enum(['1', '2']).optional() })
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const prospect = routeId(event)
  // A phone back from a day with no signal sends many at once; past this the rest wait on it
  if (!allowRequest(`scout-photo:${user.id}`, 60, 600_000)) throw createError({ statusCode: 429, statusMessage: 'That\'s a lot of photos at once. The rest go in a few minutes.' })
  const bytes = await readOnePhoto(event, FIELD_PHOTO_MAX_BYTES, FIELD_PHOTO_WORDS)
  const form = Object.fromEntries(((await readMultipartFormData(event)) ?? []).filter(p => p.name && !p.filename).map(p => [p.name!, p.data.toString('utf8')]))
  const input = about.safeParse(form)
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Add the photo again.' })
  return await addFieldPhoto({ orgId: org.id, userId: user.id }, prospect, { id: input.data.id, kind: input.data.kind, takenBy: input.data.takenBy ?? null, told: Number(input.data.told ?? 0) }, async () => bytes)
})
