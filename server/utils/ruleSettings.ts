import { asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { platformSetting, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { checkRules, rulesAsMade, rulesAtFrom, rulesDiff, rulesFrom, rulesKey, titleInSentence, type RuleEra, type RuleGroup, type RuleValues } from '../../layers/shared/shared/utils/ruleSettings'

/**
 * Business rules as settings (D267, #650): each group is the platform
 * setting `rules.<group>` over its defaults, kept 15 seconds in each process
 * and dropped on a save here. Saved as the tax and code settings are (D170,
 * D215): two-step sign-in (the route), a reason, bounds, the version read
 * (409), one save at a time, the history and the audit log. Forward only:
 * whatever was made under the old rules keeps them.
 */
const cache = new Map<string, { at: number, value: { settings: RuleValues, updatedAt: string | null, found: boolean, valid: boolean } }>()

export async function getRules<T extends RuleValues>(g: RuleGroup<T>, opts: { fresh?: boolean, host?: string | null } = {}): Promise<{ settings: T, updatedAt: string | null, own?: boolean }> {
  // A host rule (D267, #658): the host's own row, else the platform's
  if (opts.host && g.hostOwned) {
    const own = await readRow(g, rulesKey(g, opts.host), opts.fresh)
    // A stored row that fails the check counts as none: the host follows the platform's, never the bare defaults
    if (own.found && own.valid) return { settings: own.settings as T, updatedAt: own.updatedAt, own: true }
    const platform = await readRow(g, rulesKey(g), opts.fresh)
    // The version is the host's row when there is one (a broken row), so its owner can save over it
    return { settings: platform.settings as T, updatedAt: own.found ? own.updatedAt : null, own: false }
  }
  const row = await readRow(g, rulesKey(g), opts.fresh)
  return { settings: row.settings as T, updatedAt: row.updatedAt }
}

async function readRow<T extends RuleValues>(g: RuleGroup<T>, key: string, fresh?: boolean): Promise<{ settings: RuleValues, updatedAt: string | null, found: boolean, valid: boolean }> {
  const hit = cache.get(key)
  if (!fresh && hit && Date.now() - hit.at < 15_000) return structuredClone(hit.value)
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, key)).limit(1)
  const value = { settings: rulesFrom(g, row?.value), updatedAt: row ? row.updatedAt.toISOString() : null, found: !!row, valid: !!row && 'settings' in checkRules(g, row.value, true) }
  cache.set(key, { at: Date.now(), value })
  return structuredClone(value)
}

/** The rules now, without the version; for a host rule, the host's (its own, else the platform's) */
export const rulesNow = async <T extends RuleValues>(g: RuleGroup<T>, host?: string | null) => (await getRules(g, { host })).settings

/**
 * A platform group's values over time, oldest first, from its history: for a
 * rule read long after what it covers was made (how long data is kept, #664),
 * where every record would otherwise need its own copy. Before the first
 * change they were the defaults. Always read fresh: the jobs that delete by
 * them run once a day, and a wrong answer can't be undone.
 */
export async function rulesEras<T extends RuleValues>(g: RuleGroup<T>): Promise<RuleEra<T>[]> {
  const rows = await getAdminDB().select({ before: settingChange.before, after: settingChange.after, at: settingChange.createdAt }).from(settingChange)
    .where(eq(settingChange.key, rulesKey(g))).orderBy(asc(settingChange.createdAt), asc(settingChange.id))
  if (!rows.length) return [{ from: null, to: null, rules: await rulesNow(g) }]
  return [
    { from: null, to: rows[0]!.at, rules: rulesAsMade(g, rows[0]!.before) },
    ...rows.map((r, i) => ({ from: r.at, to: rows[i + 1]?.at ?? null, rules: rulesAsMade(g, r.after) }))
  ]
}

/** What a host was under at any moment (#730): its own, the platform's or the defaults, from both histories, with the moments either changed. Always read fresh; `db`: the transaction that asks, so it needs no second connection */
export async function hostRulesOverTime<T extends RuleValues>(g: RuleGroup<T>, host: string, db: Pick<ReturnType<typeof getAdminDB>, 'select'> = getAdminDB()): Promise<{ at: (d: Date) => T, changes: Date[] }> {
  const keys = [rulesKey(g), rulesKey(g, host)]
  const [changes, now] = await Promise.all([
    db.select({ key: settingChange.key, before: settingChange.before, after: settingChange.after, at: settingChange.createdAt }).from(settingChange).where(inArray(settingChange.key, keys)).orderBy(asc(settingChange.createdAt), asc(settingChange.id)),
    db.select({ key: platformSetting.key, value: platformSetting.value }).from(platformSetting).where(inArray(platformSetting.key, keys))
  ])
  const of = (key: string) => ({ changes: changes.filter(c => c.key === key), now: now.find(r => r.key === key)?.value ?? null })
  const [platform, own] = [of(keys[0]!), of(keys[1]!)]
  return { at: rulesAtFrom(g, { platform: platform.changes, host: own.changes, platformNow: platform.now, hostNow: own.now }), changes: changes.map(c => c.at) }
}

export function clearRules() {
  cache.clear()
}

export async function saveRules<T extends RuleValues>(g: RuleGroup<T>, input: unknown, opts: { userId: string, reason: string, basedOn: string | null, host?: string | null }) {
  const checked = checkRules(g, input)
  if ('error' in checked) throw createError({ statusCode: 422, statusMessage: checked.error })
  const next = checked.settings
  const reason = checkReason(opts.reason)
  const host = g.hostOwned ? opts.host ?? null : null
  const key = rulesKey(g, host)
  let was: T | undefined
  const out = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`platform_setting:${key}`}))`)
    const [row] = await tx.select().from(platformSetting).where(eq(platformSetting.key, key)).limit(1)
    if ((row ? row.updatedAt.toISOString() : null) !== opts.basedOn) throw createError({ statusCode: 409, statusMessage: `Someone saved ${titleInSentence(g)} since you opened them. Open them again to see their change.` })
    // A host's first own rules change from the platform's, which it followed until now
    const [platform] = host && !row ? await tx.select().from(platformSetting).where(eq(platformSetting.key, rulesKey(g))).limit(1) : []
    const before = was = rulesFrom(g, row?.value ?? platform?.value)
    const changes = rulesDiff(g, before, next)
    if (!changes.length && (row || !host)) throw createError({ statusCode: 400, statusMessage: 'Nothing changed.' })
    const now = new Date()
    if (row) await tx.update(platformSetting).set({ value: next, updatedBy: opts.userId, updatedAt: now }).where(eq(platformSetting.key, key))
    else await tx.insert(platformSetting).values({ key, value: next, updatedBy: opts.userId, updatedAt: now })
    await tx.insert(settingChange).values({ key, before: row ? before : (host ? before : null), after: next, reason, changedBy: opts.userId })
    return { changes, updatedAt: now.toISOString() }
  })
  clearKey(key)
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: 'rules.settings_changed', targetType: 'platform_setting', targetId: key, details: JSON.stringify({ reason, changes: out.changes.map(c => `${c.field}: ${c.before} → ${c.after}`) }), change: valuesOf(out.changes, was, next) })
  return { ok: true, settings: next, ...out }
}

/**
 * A host goes back to the platform's rules (#658): its own row goes, with a
 * reason and the version read, kept in the history and the audit log.
 */
export async function clearHostRules<T extends RuleValues>(g: RuleGroup<T>, host: string, opts: { userId: string, reason: string, basedOn: string | null }) {
  if (!g.hostOwned) throw createError({ statusCode: 404, statusMessage: 'No such rules' })
  const reason = checkReason(opts.reason)
  const key = rulesKey(g, host)
  let was: T | undefined
  const out = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`platform_setting:${key}`}))`)
    const [row] = await tx.select().from(platformSetting).where(eq(platformSetting.key, key)).limit(1)
    if (!row) throw createError({ statusCode: 400, statusMessage: 'These already follow the platform\'s.' })
    if (row.updatedAt.toISOString() !== opts.basedOn) throw createError({ statusCode: 409, statusMessage: `Someone saved ${titleInSentence(g)} since you opened them. Open them again to see their change.` })
    const [platform] = await tx.select().from(platformSetting).where(eq(platformSetting.key, rulesKey(g))).limit(1)
    const before = was = rulesFrom(g, row.value)
    const after = rulesFrom(g, platform?.value)
    await tx.delete(platformSetting).where(eq(platformSetting.key, key))
    await tx.insert(settingChange).values({ key, before, after: { ...after, cleared: true }, reason, changedBy: opts.userId })
    return { changes: rulesDiff(g, before, after), settings: after }
  })
  clearKey(key)
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: 'rules.host_settings_cleared', targetType: 'platform_setting', targetId: key, details: JSON.stringify({ reason, changes: out.changes.map(c => `${c.field}: ${c.before} → ${c.after}`) }), change: valuesOf(out.changes, was, out.settings) })
  return { ok: true, ...out }
}

/** The values themselves for the event log (#990), which keeps numbers and choices, not their words on the page */
const valuesOf = (changes: Array<{ field: string }>, before: RuleValues | undefined, after: RuleValues) => changes.map(c => ({ field: c.field, before: before?.[c.field], after: after[c.field] }))

function checkReason(raw: string) {
  const reason = raw.trim()
  if (reason.length < 3 || reason.length > 300) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  return reason
}

/** A save drops its own copy; a platform save also drops the hosts' copies, which may be following it */
function clearKey(key: string) {
  const platform = key.split('@')[0]!
  for (const k of [...cache.keys()]) if (k === key || (key === platform && k.startsWith(`${platform}@`))) cache.delete(k)
}

/** The group's changes, newest first, with who and why */
export async function rulesHistory<T extends RuleValues>(g: RuleGroup<T>, limit = 30, host?: string | null) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, createdAt: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, rulesKey(g, host))).orderBy(desc(settingChange.createdAt)).limit(limit)
  return rows.map(r => ({ id: r.id, at: r.createdAt.toISOString(), by: r.by ?? 'Someone', reason: r.reason, changes: rulesDiff(g, rulesFrom(g, r.before), rulesFrom(g, r.after)) }))
    // A change only to settings since moved to another group shows there (#674), not as an empty line here
    .filter(r => r.changes.length > 0)
}
