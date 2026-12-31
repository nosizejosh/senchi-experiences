import type { H3Event } from 'h3'
import { z } from '../../../shared/app/utils/zod'

/** What the trip days' routes read from a request (#1112) */
export function idParam(event: H3Event): string {
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return id.data
}
const driver = z.object({ name: z.string().max(200), phone: z.string().max(40), car: z.string().max(200) })
export async function driverBody(event: H3Event) {
  const b = driver.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the driver\'s name, phone number and car.' })
  return b.data
}
