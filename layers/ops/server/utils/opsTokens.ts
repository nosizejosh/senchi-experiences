import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { opsToken, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { AI_DESKS, STAFF_DESK_IDS, type AiDeskId } from '../../../concierge/shared/utils/aiDesks'
import { OPS_RULES } from '../../shared/utils/opsRules'
import { isOpsTool, OPS_TEXT, opsTokenState, type OpsToolName } from '../../shared/utils/opsTools'

/**
 * A desk's token (#1092, D498): made by a sys-admin with two-step sign-in,
 * shown once, kept as its sha256 alone. 32 random bytes need no salt: nobody
 * can guess one to try against the hash. It works while whoever made it is
 * still a sys-admin, until it runs out or is revoked.
 */
const PREFIX = 'ops_'
const SHAPE = /^ops_[A-Za-z0-9_-]{43}$/
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')
const no = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

export interface OpsCaller { id: string, desk: AiDeskId, tools: OpsToolName[] }

/** Whose token this is; null for anything that opens nothing, whatever the reason */
export async function opsCaller(header: string | undefined): Promise<OpsCaller | null> {
  const token = /^Bearer (\S+)$/i.exec(header ?? '')?.[1]
  if (!token || !SHAPE.test(token)) return null
  const [t] = await getAdminDB().select({ id: opsToken.id, desk: opsToken.desk, tools: opsToken.tools, expiresAt: opsToken.expiresAt, revokedAt: opsToken.revokedAt, role: userTable.role, banned: userTable.banned })
    .from(opsToken).innerJoin(userTable, eq(userTable.id, opsToken.createdBy)).where(eq(opsToken.tokenHash, hashOf(token))).limit(1)
  if (!t || opsTokenState(t) !== 'live' || !isSystemAdmin(t.role) || t.banned) return null
  if (!(STAFF_DESK_IDS as string[]).includes(t.desk)) return null
  return { id: t.id, desk: t.desk as AiDeskId, tools: t.tools.filter(isOpsTool) }
}

/** One more call by it, for the page */
export const countOpsCall = (id: string) => getAdminDB().update(opsToken).set({ calls: sql`${opsToken.calls} + 1`, lastUsedAt: new Date() }).where(eq(opsToken.id, id))

/** Lets one more thing be left today, or false: looked at and counted in one statement, so calls at once can't pass the day's number together */
export async function mayLeave(id: string, aDay: number): Promise<boolean> {
  const today = sql`(now() at time zone 'Africa/Accra')::date`
  const rows = await getAdminDB().update(opsToken)
    .set({ leftOn: today, leftToday: sql`case when ${opsToken.leftOn} = ${today} then ${opsToken.leftToday} + 1 else 1 end` })
    .where(and(eq(opsToken.id, id), sql`(${opsToken.leftOn} is distinct from ${today} or ${opsToken.leftToday} < ${aDay})`)).returning({ id: opsToken.id })
  return rows.length === 1
}

/** One counted for a call that then left nothing */
export const leftNothing = (id: string) => getAdminDB().update(opsToken).set({ leftToday: sql`greatest(${opsToken.leftToday} - 1, 0)` }).where(eq(opsToken.id, id))

export async function makeOpsToken(by: string, o: { desk: string, label: string, tools: string[], days: number }) {
  const { tokenDays } = await rulesNow(OPS_RULES)
  const label = o.label.replace(/\s+/g, ' ').trim()
  const tools = [...new Set(o.tools)]
  if (!(STAFF_DESK_IDS as string[]).includes(o.desk)) throw no(422, 'Choose a desk.')
  if (!label || label.length > OPS_TEXT.label) throw no(422, `Say what it is for, in up to ${OPS_TEXT.label} characters.`)
  if (!tools.length || !tools.every(isOpsTool)) throw no(422, 'Tick at least one thing it may do.')
  if (!Number.isInteger(o.days) || o.days < 1 || o.days > tokenDays) throw no(422, `It can last from 1 to ${tokenDays} days.`)
  const token = `${PREFIX}${randomBytes(32).toString('base64url')}`
  const now = new Date()
  const id = await getAdminDB().transaction(async (tx) => {
    const [row] = await tx.insert(opsToken).values({ desk: o.desk, label, tools, tokenHash: hashOf(token), ending: token.slice(-4), createdBy: by, createdAt: now, expiresAt: new Date(now.getTime() + o.days * 86_400_000) }).returning({ id: opsToken.id })
    // Its desk and how many tools, never its label (typed) or any of the token
    await trace({ action: 'ops.token_made', level: 'platform', userId: by, subject: { type: 'ops_token', id: row!.id }, facts: { desk: o.desk, items: tools.length, days: o.days } }, tx)
    return row!.id
  })
  return { id, token }
}

/** Stops one at once. Revoked twice is still revoked */
export async function revokeOpsToken(by: string, id: string) {
  return await getAdminDB().transaction(async (tx) => {
    const [row] = await tx.update(opsToken).set({ revokedAt: new Date(), revokedBy: by }).where(and(eq(opsToken.id, id), isNull(opsToken.revokedAt))).returning({ desk: opsToken.desk })
    if (row) await trace({ action: 'ops.token_revoked', level: 'platform', userId: by, subject: { type: 'ops_token', id }, facts: { desk: row.desk } }, tx)
    else if (!(await tx.select({ id: opsToken.id }).from(opsToken).where(eq(opsToken.id, id)).limit(1)).length) throw no(404, 'No such token')
    return { ok: true }
  })
}

/** Every token for the page, the newest first: never its hash */
export async function listOpsTokens() {
  const rows = await getAdminDB().select({ id: opsToken.id, desk: opsToken.desk, label: opsToken.label, tools: opsToken.tools, ending: opsToken.ending, createdAt: opsToken.createdAt, expiresAt: opsToken.expiresAt, revokedAt: opsToken.revokedAt, lastUsedAt: opsToken.lastUsedAt, calls: opsToken.calls, by: userTable.name, role: userTable.role, banned: userTable.banned })
    .from(opsToken).leftJoin(userTable, eq(userTable.id, opsToken.createdBy)).orderBy(desc(opsToken.createdAt)).limit(TOKENS_SHOWN)
  return rows.map(({ role, banned, ...t }) => ({
    ...t, deskName: AI_DESKS[t.desk as AiDeskId]?.name ?? t.desk, tools: t.tools.filter(isOpsTool),
    // Whoever made it is no longer a sys-admin: it opens nothing until they are again
    state: opsTokenState(t) === 'live' && (!isSystemAdmin(role) || banned) ? 'lapsed' as const : opsTokenState(t),
    createdAt: t.createdAt.toISOString(), expiresAt: t.expiresAt.toISOString(), revokedAt: t.revokedAt?.toISOString() ?? null, lastUsedAt: t.lastUsedAt?.toISOString() ?? null
  }))
}
const TOKENS_SHOWN = 100
