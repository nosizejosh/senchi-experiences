import type { H3Event } from 'h3'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { memoryInvite, memoryMember, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { albumState } from '../../shared/utils/memories'
import { INVITE_TOKEN, addPhoneKey, albumGroupById, albumNotFound, albumToday, hashInviteToken, newAlbumKey, setAlbumCookies, type AlbumGroup } from './memoryData'

/**
 * The guest of honour's invite to the album (#588, D258), from their side.
 * The link /m/<token> is unguessable and works once. Reading it (the page,
 * and a chat app's link preview) spends nothing; only `redeemInvite()` does,
 * when they tap Open the album. A used, ended, made-up or replaced token,
 * an album that isn't open, and a plan that is no longer a surprise all
 * answer the same 404. 20 a minute per address.
 */

function guard(event: H3Event): string {
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  if (!allowRequest(`memories-invite-open:${clientIp(event)}`, 20, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const token = String(getRouterParam(event, 'token') ?? '')
  if (!INVITE_TOKEN.test(token)) throw albumNotFound()
  return token
}

/** The group an invite opens, when the invite is live and the album is open to a surprise's guest of honour */
async function openFor(groupId: string): Promise<{ g: AlbumGroup, keptUntil: string } | null> {
  const g = await albumGroupById(groupId)
  if (!g?.surprise?.forName) return null
  const state = albumState(g.onDate, g.endsOn, albumToday())
  return state.state === 'open' ? { g, keptUntil: state.keptUntil } : null
}

/** What the invite's page shows: the guest of honour's first name and the trip; nothing else */
export async function peekInvite(event: H3Event) {
  const token = guard(event)
  const db = getAdminDB()
  const [inv] = await db.select({ groupId: memoryInvite.groupId }).from(memoryInvite)
    .where(and(eq(memoryInvite.tokenHash, hashInviteToken(token)), isNull(memoryInvite.usedAt), gt(memoryInvite.expiresAt, new Date()))).limit(1)
  const open = inv ? await openFor(inv.groupId) : null
  if (!open) throw albumNotFound()
  const [t] = await db.select({ name: theme.name, tokens: theme.tokens }).from(theme).where(eq(theme.slug, open.g.themeSlug)).limit(1)
  return { forName: open.g.surprise!.forName, title: open.g.plan.name || t?.name || 'Your trip', theme: open.g.themeSlug, tokens: (t?.tokens as Record<string, unknown> | undefined) ?? null }
}

/**
 * Spend the invite on this phone: the guest of honour's album member (made
 * the first time), a key of this phone's own (D243), the album's cookies
 * (D241). The invite is claimed and the key issued in one transaction, so a
 * second tap, or two phones at once, get one key between them; anything that
 * fails leaves the invite unused.
 */
export async function redeemInvite(event: H3Event) {
  const token = guard(event)
  const key = newAlbumKey()
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    const [inv] = await tx.update(memoryInvite).set({ usedAt: new Date() })
      .where(and(eq(memoryInvite.tokenHash, hashInviteToken(token)), isNull(memoryInvite.usedAt), gt(memoryInvite.expiresAt, new Date())))
      .returning({ id: memoryInvite.id, groupId: memoryInvite.groupId })
    if (!inv) throw albumNotFound()
    const open = await openFor(inv.groupId)
    if (!open) throw albumNotFound()
    let [me] = await tx.select({ id: memoryMember.id }).from(memoryMember).where(and(eq(memoryMember.groupId, inv.groupId), eq(memoryMember.honour, true))).limit(1)
    if (!me) [me] = await tx.insert(memoryMember).values({ groupId: inv.groupId, groupMemberId: null, role: 'member', honour: true }).returning({ id: memoryMember.id })
    await addPhoneKey(tx as unknown as ReturnType<typeof getAdminDB>, me!.id, key)
    return { invite: inv.id, member: me!.id, code: open.g.code, keptUntil: open.keptUntil, groupId: inv.groupId }
  })
  setAlbumCookies(event, out.code, key, out.keptUntil)
  await logAuditEvent({ category: 'memories', action: 'memory_invite_used', targetType: 'memory_invite', targetId: out.invite, status: 'success', details: JSON.stringify({ group: out.groupId, member: out.member }) })
  return { code: out.code, key, keptUntil: out.keptUntil }
}
