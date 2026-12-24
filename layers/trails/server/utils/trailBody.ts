import type { H3Event } from 'h3'
import { z } from 'zod'

/** The editor's save: the trail as written (checked by cleanTrail) and the version it was read at (0: the first save) */
const body = z.object({ trail: z.record(z.string(), z.unknown()), version: z.number().int().min(0) }).strict()

export async function trailBody (event: H3Event) {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Check the form' })
  return parsed.data
}
