import sharp from 'sharp'
import { readFieldPhoto } from '../../../../../files/server/utils/fieldPhoto'
import { guidePhoto, GUIDE_PHOTO_WIDTHS } from '../../../utils/guide'
import { guideParam, notOnGuide } from '../../../utils/guideRoute'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'

/** GET /api/guide/photos/:slug?w= — public (#1128): the photo a place's page shows, at a card's width or a page's, only while the page is on the guide and we may use its photos. Drawn again each time it isn't kept, for five minutes at most, so a no ends it */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`guide-photo:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Try again in a minute.' })
  const slug = guideParam(event)
  const at = slug ? await guidePhoto(slug) : null
  if (!at) throw notOnGuide()
  const width = GUIDE_PHOTO_WIDTHS.find(w => String(w) === getQuery(event).w) ?? GUIDE_PHOTO_WIDTHS.at(-1)!
  setHeaders(event, { 'cache-control': 'public, max-age=300', 'etag': `"${at.id}-${width}"` })
  if (getHeader(event, 'if-none-match') === `"${at.id}-${width}"`) return sendNoContent(event, 304)
  const bytes = await readFieldPhoto(at)
  if (!bytes) throw notOnGuide()
  setHeaders(event, { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff' })
  return await sharp(bytes).resize({ width, withoutEnlargement: true }).webp({ quality: 74 }).toBuffer()
})
