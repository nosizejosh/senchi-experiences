import type { H3Event } from 'h3'
import { z } from '../../layers/shared/app/utils/zod'

/** The invitation id in the address. One that isn't a UUID names no invitation (Postgres would answer 500 to it), so it is the same 404 as any other missing one (#1391) */
export function invitationIdOf(event: H3Event): string {
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw createError({ statusCode: 404, statusMessage: 'Invitation not found' })
  return id.data
}
