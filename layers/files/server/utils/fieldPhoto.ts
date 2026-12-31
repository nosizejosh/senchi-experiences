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
/** Deletes a copy. Tried three times and never throws: one left behind is logged by its key, and the answer says whether it is gone */
export async function destroyFieldPhoto(p: FieldPhotoAt): Promise<boolean> {
  const key = keyOf(p)
  for (let i = 1; ; i++) {
    try {
      await (await orgFileStorage()).delete(key)
      return true
    }
    catch (e) {
      if (i < 3) { await new Promise(r => setTimeout(r, 250 * i)); continue }
      console.warn(`[scout photos] ${key} not deleted: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
      return false
    }
  }
}

/** The copy itself, for a caller that has checked it may be used: read by a desk (#1104), or drawn again for a listing (#1266). Null when the store has none */
export const readFieldPhoto = async (p: FieldPhotoAt) => await (await orgFileStorage()).read(keyOf(p))

/** One's bytes, for a copy under another roof: their gate's, once we sell them (#1307) */
export const readFieldPhoto = async (p: FieldPhotoAt) => await (await orgFileStorage()).read(keyOf(p))

/** Sends one the caller has already checked may be seen. The browser asks again each time, so losing access ends it at once */
export async function sendFieldPhoto(event: H3Event, p: FieldPhotoAt) {
  setHeaders(event, { 'cache-control': 'private, no-cache', 'etag': `"${p.id}"` })
  if (getHeader(event, 'if-none-match') === `"${p.id}"`) return sendNoContent(event, 304)
  const bytes = await readFieldPhoto(p)
  if (!bytes) throw createError({ statusCode: 404, statusMessage: 'Photo not found' })
  setHeaders(event, { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff' })
  return bytes
}
