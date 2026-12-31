import type { H3Event } from 'h3'
import { z } from '../../../shared/app/utils/zod'
import { GATE_PHOTO_MAX_BYTES, GATE_PHOTO_WORDS } from './gatePhoto'
import type { GateInput } from './gates'

/**
 * What every way of pinning a gate sends (#1307): one form, so the photo and
 * the answers are kept together or not at all. `about` is the answers as
 * JSON; `photo` the picture, when there is a new one.
 */
const point = z.object({ lat: z.number(), lng: z.number(), within: z.number().min(0).max(100_000).nullable().default(null) }).strict()
const word = z.string().max(400).nullable().optional()
const about = z.object({
  landmark: word, place: word, side: word, from: word, to: word, look: word,
  pin: point.nullable().default(null), there: z.boolean().default(false),
  landmarkPin: point.nullable().optional(),
  spot: z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) }).strict().nullable().optional(),
  photoOff: z.boolean().optional(), seen: z.number().int().nullable().optional()
}).strict()

export async function readGateInput(event: H3Event): Promise<GateInput> {
  // As one photo is read (#744): a body that doesn't say its size, or says too much, is refused before it is in memory
  const length = getHeader(event, 'content-length')
  if (!length) throw createError({ statusCode: 411, statusMessage: GATE_PHOTO_WORDS.size })
  if (Number(length) > GATE_PHOTO_MAX_BYTES + 64 * 1024) throw createError({ statusCode: 413, statusMessage: GATE_PHOTO_WORDS.size })
  const unread = () => createError({ statusCode: 400, statusMessage: 'One of those answers can\'t be read. Reload the page and try again.' })
  const parts = (await readMultipartFormData(event).catch(() => null)) ?? []
  const files = parts.filter(p => p.name === 'photo' && p.filename && p.data?.length)
  if (files.length > 1) throw createError({ statusCode: 400, statusMessage: GATE_PHOTO_WORDS.none })
  let said: unknown
  try { said = JSON.parse(parts.find(p => p.name === 'about' && !p.filename)?.data.toString('utf8') ?? '') }
  catch { throw unread() }
  const input = about.safeParse(said)
  if (!input.success) throw unread()
  const { pin, there, landmarkPin, spot, photoOff, seen, ...words } = input.data
  return { words, pin, there, landmarkPin, spot, seen, photo: files[0]?.data ?? (photoOff ? null : undefined) }
}
export const readLandmarkPin = async (event: H3Event) => {
  const input = z.object({ pin: point }).strict().safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'That pin can\'t be read. Try again.' })
  return input.data.pin
}
