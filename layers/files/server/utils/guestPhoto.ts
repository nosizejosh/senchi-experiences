import type { Buffer } from 'node:buffer'
import sharp from 'sharp'
import { redrawPhoto, type PhotoWords } from './photoUpload'
import { orgFileStorage } from './orgFiles'

/**
 * A photo guests will see (#744, D324): drawn again once per width and kept
 * in the private store as `photos/<photo id>/<width>.webp` (D165). Knows
 * nothing of listings or products: who may look is the caller's to decide.
 */
const keyOf = (id: string, width: number) => `photos/${id}/${width}.webp`
/** No taller than this many times its width: a long screenshot isn't a photo of a place */
const TALLEST = 2

export interface DrawnPhoto { width: number, bytes: Buffer }

/** The photo at each width, never made larger than it was; refused when it is narrower than `least` */
export async function drawGuestPhoto(bytes: Uint8Array, widths: readonly number[], least: number, words: PhotoWords & { small: string }): Promise<DrawnPhoto[]> {
  return await redrawPhoto(bytes, words, async (upright) => {
    // Turned upright first: what a phone stores sideways is as wide as it is shown
    const { data, info } = await upright.resize({ width: widths.at(-1)!, height: widths.at(-1)! * TALLEST, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
    if (info.width < least) throw createError({ statusCode: 422, statusMessage: words.small })
    const raw = { width: info.width, height: info.height, channels: info.channels }
    const out: DrawnPhoto[] = []
    // One at a time: a phone's photo is large in memory
    for (const width of widths) out.push({ width, bytes: await sharp(data, { raw }).resize({ width, withoutEnlargement: true }).flatten({ background: '#ffffff' }).webp({ quality: 72, effort: 5 }).toBuffer() })
    return out
  })
}

/** Keeps every width, or none: one the store refuses takes the others away again */
export async function storeGuestPhoto(id: string, photos: DrawnPhoto[]) {
  const storage = await orgFileStorage()
  try {
    for (const p of photos) await storage.upload(p.bytes, keyOf(id, p.width), 'image/webp')
  }
  catch (e) {
    await destroyGuestPhoto(id, photos.map(p => p.width)).catch(() => {})
    throw e
  }
}

export const readGuestPhoto = async (id: string, width: number) => await (await orgFileStorage()).read(keyOf(id, width))

/** Every width gone from the store; throws when one stays, so the caller keeps its record and tries again */
export async function destroyGuestPhoto(id: string, widths: readonly number[]) {
  const storage = await orgFileStorage()
  for (const w of widths) await storage.delete(keyOf(id, w))
}
