import { Buffer } from 'node:buffer'
import type { H3Event } from 'h3'
import sharp, { type Sharp } from 'sharp'
import { sniffFileType } from '../../shared/utils/orgFiles'

/**
 * Taking in one photo (#501, D296; #744, D324): what is sent is never kept
 * or served, only a picture drawn again from it. Shared by staff photos and
 * partners' listing photos, so both refuse the same things.
 */
export interface PhotoWords { none: string, size: string, type: string, broken: string }

/** The one photo in a multipart request: its size said first (411), one file (400), up to `maxBytes` (413) */
export async function readOnePhoto(event: H3Event, maxBytes: number, words: PhotoWords): Promise<Buffer> {
  // A body that doesn't say its size can't be refused before it's all in memory; every browser says it
  const length = getHeader(event, 'content-length')
  if (!length) throw createError({ statusCode: 411, statusMessage: words.size })
  // Refuse a big body before reading it into memory (the form adds a little around the file)
  if (Number(length) > maxBytes + 64 * 1024) throw createError({ statusCode: 413, statusMessage: words.size })
  const files = ((await readMultipartFormData(event)) ?? []).filter(p => p.filename && p.data?.length)
  if (files.length !== 1) throw createError({ statusCode: 400, statusMessage: words.none })
  if (files[0]!.data.length > maxBytes) throw createError({ statusCode: 413, statusMessage: words.size })
  return files[0]!.data
}

/**
 * Draws a sent photo again. The bytes say what it is (never its name or the
 * browser's type; SVG isn't taken); it is decoded and turned upright, then
 * `draw` sizes and writes it, which leaves behind anything hidden in the
 * file, the place it was taken included.
 */
export async function redrawPhoto<T>(bytes: Uint8Array, words: PhotoWords, draw: (upright: Sharp) => Promise<T>): Promise<T> {
  const type = sniffFileType(bytes)
  if (!type || !type.startsWith('image/')) throw createError({ statusCode: 415, statusMessage: words.type })
  try {
    // A small file can unpack to a huge picture: past 50 megapixels it is refused before it is decoded
    return await draw(sharp(Buffer.from(bytes), { limitInputPixels: 50_000_000, failOn: 'error' }).rotate())
  }
  catch (e) {
    if ((e as { statusCode?: number }).statusCode) throw e
    throw createError({ statusCode: 422, statusMessage: words.broken })
  }
}
