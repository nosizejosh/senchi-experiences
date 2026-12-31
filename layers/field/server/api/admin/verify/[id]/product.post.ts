import { z } from '../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { LISTING_LIMITS as MAX } from '../../../../../../catalogue/shared/utils/partnerListing'
import { plainNameProblem } from '~~/server/utils/plainText'
import { photoChoices } from '../../../../utils/verifyBody'
import { putPhotos, type PhotosPut } from '../../../../utils/verifyPhotos'
import { linkProduct, makeProduct } from '../../../../utils/verify'

/** POST /api/admin/verify/:id/product — a draft product out of a pack that passed, under an agreement (D292), or `productId` when it is in Catalogue already. The price is the pack's own, chosen by its place, never one that is sent */
const lines = z.array(z.string().trim().min(1).max(MAX.line)).max(MAX.lines)
const body = z.union([
  z.object({ productId: z.uuid() }).strict(),
  z.object({
    partnershipId: z.uuid(), name: z.string().trim().max(MAX.name), description: z.string().trim().max(MAX.description), rate: z.number().int().min(0).max(100), groups: z.number().int().min(1).max(MAX.places),
    excluded: lines, /* a page open since before these sends neither */ alsoIncluded: lines.default([]), bring: lines.default([]), meetingPoint: z.string().trim().max(MAX.meetingPoint), durationMinutes: z.number().int().min(5).max(MAX.minutes).nullable(),
    minGuests: z.number().int().min(1).max(MAX.guests), maxGuests: z.number().int().min(1).max(MAX.guests).nullable(), times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).max(MAX.times), outdoors: z.boolean(), photos: photoChoices.default([])
  }).strict()
])
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'One of those answers can\'t be read. Reload the page and try again.' })
  const d = input.data
  if ('productId' in d) return await linkProduct(me.id, routeId(event), d.productId)
  // As a partner's own listing: a name is plain words, no links or markup (D291)
  const problem = d.name ? plainNameProblem(d.name, 'A name', 1, MAX.name) : null
  if (problem) throw createError({ statusCode: 422, statusMessage: problem })
  const { photos, ...given } = d
  const made = await makeProduct(me.id, routeId(event), given, photos)
  if (!photos.length) return made
  // The product is made whatever becomes of its photos: the page offers them again
  const put = await putPhotos(me.id, routeId(event), photos).catch((e: { statusMessage?: string }): PhotosPut => ({ on: 0, missed: [{ id: null, why: e.statusMessage ?? 'The photos didn\'t go on. Try again in a minute.' }] }))
  return { ...made, photos: put }
})
