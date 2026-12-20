import { desc, eq, sql } from 'drizzle-orm'
import { platformSetting, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { checkRules, rulesDiff, rulesFrom, rulesKey, type RuleGroup, type RuleValues, rulesNoun } from '../../layers/shared/shared/utils/ruleSettings'

/**
 * Business rules as settings (D267, #650): each group is the platform
 * setting `rules.<group>` over its defaults, kept 15 seconds in each process
 * and dropped on a save here. Saved as the tax and code settings are (D170,
 * D215): two-step sign-in (the route), a reason, bounds, the version read
 * (409), one save at a time, the history and the audit log. Forward only:
 * whatever was made under the old rules keeps them.
 */
const cache = new Map<string, { at: number, value: { settings: RuleValues, updatedAt: string | null } }>()

export async function getRules<T extends RuleValues>(g: RuleGroup<T>, opts: { fresh?: boolean } = {}): Promise<{ settings: T, updatedAt: string | null }> {
  const key = rulesKey(g)
  const hit = cache.get(key)
  if (!opts.fresh && hit && Date.now() - hit.at < 15_000) return structuredClone(hit.value) as { settings: T, updatedAt: string | null }
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, key)).limit(1)
  const value = { settings: rulesFrom(g, row?.value), updatedAt: row ? row.updatedAt.toISOString() : null }
  cache.set(key, { at: Date.now(), value })
  return structuredClone(value)
}

/** The rules now, without the version */
export const rulesNow = async <T extends RuleValues>(g: RuleGroup<T>) => (await getRules(g)).settings

export function clearRules() {
  cache.clear()
}

export async function saveRules<T extends RuleValues>(g: RuleGroup<T>, input: unknown, opts: { userId: string, reason: string, basedOn: string | null }) {
  const checked = checkRules(g, input)
  if ('error' in checked) throw createError({ statusCode: 422, statusMessage: checked.error })
  const next = checked.settings
  const reason = opts.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const key = rulesKey(g)
  const out = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`platform_setting:${key}`}))`)
    const [row] = await tx.select().from(platformSetting).where(eq(platformSetting.key, key)).limit(1)
    if ((row ? row.updatedAt.toISOString() : null) !== opts.basedOn) throw createError({ statusCode: 409, statusMessage: `Someone saved ${rulesNoun(g)} since you opened them. Open them again to see their change.` })
    const before = rulesFrom(g, row?.value)
    const changes = rulesDiff(g, before, next)
    if (!changes.length) throw createError({ statusCode: 400, statusMessage: 'Nothing changed.' })
    const now = new Date()
    if (row) await tx.update(platformSetting).set({ value: next, updatedBy: opts.userId, updatedAt: now }).where(eq(platformSetting.key, key))
    else await tx.insert(platformSetting).values({ key, value: next, updatedBy: opts.userId, updatedAt: now })
    await tx.insert(settingChange).values({ key, before: row ? before : null, after: next, reason, changedBy: opts.userId })
    return { changes, updatedAt: now.toISOString() }
  })
  cache.delete(key)
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: 'rules.settings_changed', targetType: 'platform_setting', targetId: key, details: JSON.stringify({ reason, changes: out.changes.map(c => `${c.field}: ${c.before} → ${c.after}`) }) })
  return { ok: true, settings: next, ...out }
}

/** The group's changes, newest first, with who and why */
export async function rulesHistory<T extends RuleValues>(g: RuleGroup<T>, limit = 30) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, createdAt: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, rulesKey(g))).orderBy(desc(settingChange.createdAt)).limit(limit)
  return rows.map(r => ({ id: r.id, at: r.createdAt.toISOString(), by: r.by ?? 'Someone', reason: r.reason, changes: rulesDiff(g, rulesFrom(g, r.before), rulesFrom(g, r.after)) }))
}
