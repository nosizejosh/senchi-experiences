import type { H3Event } from 'h3'

/** A draft at its longest, in letters that take four bytes each, and room round it */
const BODY_MOST = 64 * 1024

/** The JSON a desk sent; undefined when it isn't JSON, which each door refuses in its own words. Refused before it is read when its length says it is too long */
export async function readOpsBody(event: H3Event): Promise<unknown> {
  const tooLong = () => createError({ statusCode: 413, statusMessage: 'Too long: keep it under 64 KB.' })
  if (Number(getRequestHeader(event, 'content-length') ?? 0) > BODY_MOST) throw tooLong()
  const raw = await readRawBody(event, 'utf8').catch(() => undefined)
  if (raw && Buffer.byteLength(raw) > BODY_MOST) throw tooLong()
  try { return raw ? JSON.parse(raw) : undefined }
  catch { return undefined }
}
