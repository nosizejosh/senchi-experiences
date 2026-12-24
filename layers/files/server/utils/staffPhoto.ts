import { Buffer } from 'node:buffer'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { v7 as uuidv7 } from 'uuid'
import { user as userTable } from '~~/server/database/schema'
import { useServerAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { orgFileStorage } from './orgFiles'
import { sniffFileType } from '../../shared/utils/orgFiles'
import { STAFF_PHOTO_EDGE, STAFF_PHOTO_WORDS, staffPhotoAddress, staffPhotoKey } from '../../shared/utils/staffPhoto'

/**
 * Staff profile photos (#501, D296): only a picture we drew ourselves is ever
 * kept or served. The bytes say what was sent (never its name or the
 * browser's type; SVG isn't taken), then it is decoded, turned upright,
 * cropped to a small square and written again as WebP, which leaves behind
 * anything hidden in the file, the place it was taken included.
 */
export async function drawStaffPhoto(bytes: Uint8Array): Promise<Buffer> {
  const type = sniffFileType(bytes)
  if (!type || !type.startsWith('image/')) throw createError({ statusCode: 415, statusMessage: STAFF_PHOTO_WORDS.type })
  try {
    // A small file can unpack to a huge picture: past 50 megapixels it is refused before it is decoded
    return await sharp(Buffer.from(bytes), { limitInputPixels: 50_000_000, failOn: 'error' })
      .rotate()
      .resize(STAFF_PHOTO_EDGE, STAFF_PHOTO_EDGE, { fit: 'cover' })
      .webp({ quality: 82 })
      .toBuffer()
  }
  catch {
    throw createError({ statusCode: 422, statusMessage: STAFF_PHOTO_WORDS.broken })
  }
}

/**
 * Puts a new photo in place of the old one (or none), then deletes the old
 * copy. The new copy is stored before the person points at it and taken away
 * again if that fails, so an address always has its picture. Better-Auth
 * writes the row, which also refreshes the person's signed-in sessions.
 */
export function setStaffPhoto(userId: string, photo: Buffer | null): Promise<string | null> {
  // One change at a time for a person, so two at once can't both replace the same old photo and leave a copy behind
  const next = (changing.get(userId) ?? Promise.resolve()).catch(() => {}).then(() => swapStaffPhoto(userId, photo))
  changing.set(userId, next)
  return next.finally(() => { if (changing.get(userId) === next) changing.delete(userId) })
}
const changing = new Map<string, Promise<unknown>>()

async function swapStaffPhoto(userId: string, photo: Buffer | null): Promise<string | null> {
  const [row] = await getAdminDB().select({ image: userTable.image }).from(userTable).where(eq(userTable.id, userId)).limit(1)
  // Removing works where no store is set up (a Google photo has no copy here)
  const storage = photo ? await orgFileStorage() : null
  const image = photo ? staffPhotoAddress(userId, uuidv7()) : null
  const key = staffPhotoKey(image)
  if (photo && key) await storage!.upload(photo, key, 'image/webp')
  try {
    const ctx = await useServerAuth().$context
    await ctx.internalAdapter.updateUser(userId, { image })
  }
  catch (err) {
    if (key) await storage!.delete(key).catch(() => {})
    throw err
  }
  await deleteStaffPhoto(userId, row?.image)
  return image
}

/**
 * Deletes a person's own stored photo; nothing for no photo, a Google one, or
 * an address that names somebody else's (only this person's copies are theirs
 * to lose). Tried three times. Never throws: what's left behind is
 * unreachable, and logged by its key so it can be cleared by hand.
 */
export async function deleteStaffPhoto(userId: string, image: string | null | undefined): Promise<void> {
  const key = staffPhotoKey(image)
  if (!key?.startsWith(`people/${userId}/`)) return
  for (let tries = 1; ; tries++) {
    try {
      return await (await orgFileStorage()).delete(key)
    }
    catch (e) {
      if (tries < 3) {
        await new Promise(r => setTimeout(r, 250 * tries))
        continue
      }
      return console.warn(`[staff-photo] ${key} not deleted: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
    }
  }
}
