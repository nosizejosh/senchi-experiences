import { and, eq, isNull } from 'drizzle-orm'
import { memoryInvite } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest } from '~~/server/utils/rateLimit'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { inviteExpiry } from '../../../../shared/utils/memories'
import { albumRules, hashInviteToken, newInviteToken, requireAlbum } from '../../../utils/memoryData'

/**
 * POST /api/memories/:code/invite — an organiser invites a surprise's guest of
 * honour into the album (#588, D258), from the trip's first day while the
 * album is open. The guest of honour isn't a member of the plan (D180), so
 * this is their only way in. Answers { path, expiresAt, forName }: the link
 * `/m/<token>` works once, on the phone that taps Open the album, for the album's invite days (7 by default, #662)
 * (never past the album's end). A new invite ends the album's unused ones,
 * so only the latest link works. 403 for a member who isn't an organiser,
 * 409 when the plan isn't a surprise. Audited with ids; the token is never
 * kept or logged, only its hash. 10 a minute per member.
 */
export default defineEventHandler(async (event) => {
  const a = await requireAlbum(event, { write: true })
  if (!allowRequest(`memories-invite:${a.me.id}`, 10, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  if (a.me.role !== 'organiser') throw createError({ statusCode: 403, statusMessage: 'Only an organiser can invite someone to the album.' })
  const forName = a.group.surprise?.forName
  if (!forName) throw createError({ statusCode: 409, statusMessage: 'This trip isn\'t a surprise, so everyone on it opens the album from the group\'s page.' })
  const token = newInviteToken()
  // The album's own invite days (#662, D276; 7 by default)
  const expiresAt = inviteExpiry(new Date(), a.state.keptUntil, (await albumRules(a.group)).inviteDays)
  const db = getAdminDB()
  const id = await db.transaction(async (tx) => {
    // Only the latest link works: earlier ones nobody has used end now
    await tx.delete(memoryInvite).where(and(eq(memoryInvite.groupId, a.group.id), isNull(memoryInvite.usedAt)))
    const [row] = await tx.insert(memoryInvite).values({ groupId: a.group.id, tokenHash: hashInviteToken(token), madeBy: a.me.id, expiresAt }).returning({ id: memoryInvite.id })
    return row!.id
  })
  await logAuditEvent({ category: 'memories', action: 'memory_invite_made', targetType: 'memory_invite', targetId: id, status: 'success', details: JSON.stringify({ group: a.group.id, by: a.me.id }) })
  return { path: `/m/${token}`, expiresAt: expiresAt.toISOString(), forName }
})
