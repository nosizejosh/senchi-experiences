import { eq } from 'drizzle-orm'
import { memoryMember } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest } from '~~/server/utils/rateLimit'
import { requireAlbum } from '../../../utils/memoryData'

/**
 * POST /api/memories/:code/settings — { showPartner } (#587, D208): Show
 * them in the main album, for this person on every phone they open it on.
 * With it on, the photographer's set is on the wall with the group's own;
 * off, it stays on its own shelf. The album key in `x-memory-key`.
 * 30 a minute per member.
 */
export default defineEventHandler(async (event) => {
  const a = await requireAlbum(event, { write: true })
  if (!allowRequest(`memories-settings:${a.me.id}`, 30, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const body = (await readBody(event).catch(() => null)) as { showPartner?: unknown } | null
  if (typeof body?.showPartner !== 'boolean') throw createError({ statusCode: 400, statusMessage: 'Say whether to show the photographer\'s set in the main album' })
  await getAdminDB().update(memoryMember).set({ showPartnerInMain: body.showPartner }).where(eq(memoryMember.id, a.me.id))
  return { showPartner: body.showPartner }
})
