import type { Buffer } from 'node:buffer'
import type { H3Event } from 'h3'
import { FIELD_PHOTO_EDGE, FIELD_PHOTO_WORDS, fieldPhotoKey } from '../../shared/utils/fieldPhoto'
import { orgFileStorage } from './orgFiles'
import { redrawPhoto } from './photoUpload'

/**
 * Scouts' photos in the private store (#1103, D444), as staff photos are
 * (D296): only the picture we drew ourselves is ever kept or served. Knows
 * nothing of prospects: who may add or look is the caller's to decide.
 */
export const drawFieldPhoto = (bytes: Uint8Array): Promise<Buffer> => redrawPhoto(bytes, FIELD_PHOTO_WORDS, p => p
  .resize(FIELD_PHOTO_EDGE, FIELD_PHOTO_EDGE, { fit: 'inside', withoutEnlargement: true })
  .flatten({ background: '#ffffff' })
  .webp({ quality: 80 })
  .toBuffer())

interface FieldPhotoAt { organizationId: string, prospectId: string, id: string }
const keyOf = (p: FieldPhotoAt) => {
  const key = fieldPhotoKey(p.organizationId, p.prospectId, p.id)
  if (!key) throw createError({ statusCode: 404, statusMessage: 'Photo not found' })
  return key
}
export const storeFieldPhoto = async (p: FieldPhotoAt, bytes: Buffer) => { await (await orgFileStorage()).upload(bytes, keyOf(p), 'image/webp') }
/** Deletes a copy nothing points at any more. Tried three times and never throws: one left behind can't be opened by anyone, and is logged by its key so it can be cleared by hand */
export async function destroyFieldPhoto(p: FieldPhotoAt) {
  const key = keyOf(p)
  for (let i = 1; ; i++) {
    try { return await (await orgFileStorage()).delete(key) }
    catch (e) {
      if (i < 3) { await new Promise(r => setTimeout(r, 250 * i)); continue }
      return console.warn(`[scout photos] ${key} not deleted: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
    }
  }
}

/** Sends one the caller has already checked may be seen. The browser asks again each time, so losing access ends it at once */
export async function sendFieldPhoto(event: H3Event, p: FieldPhotoAt) {
  setHeaders(event, { 'cache-control': 'private, no-cache', 'etag': `"${p.id}"` })
  if (getHeader(event, 'if-none-match') === `"${p.id}"`) return sendNoContent(event, 304)
  const bytes = await (await orgFileStorage()).read(keyOf(p))
  if (!bytes) throw createError({ statusCode: 404, statusMessage: 'Photo not found' })
  setHeaders(event, { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff' })
  return bytes
}
