import { desc, eq, sql } from 'drizzle-orm'
import { platformSetting, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { taxDiff, taxProblems, taxWithDefaults, type TaxSettings } from '../../shared/utils/tax'

export const TAXES_KEY = 'taxes'

/** The tax and withholding settings (D215, D216), over their first values; kept 15 seconds in each process, dropped on a save here */
export async function getTaxSettings(opts: { fresh?: boolean } = {}): Promise<{ settings: TaxSettings, updatedAt: string | null }> {
  if (!opts.fresh && cached && Date.now() - cached.at < 15_000) return structuredClone(cached.value)
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, TAXES_KEY)).limit(1)
  const value = { settings: taxWithDefaults(row?.value), updatedAt: row ? row.updatedAt.toISOString() : null }
  cached = { at: Date.now(), value }
  return structuredClone(value)
}
let cached: { at: number, value: { settings: TaxSettings, updatedAt: string | null } } | null = null

/**
 * Saves the tax settings (D215, D216), as the code settings are saved
 * (D170): the route checks two-step sign-in; here a reason, bounds (422 with
 * each problem), the version read (409), one save at a time, the history and
 * the audit log. Forward only: bookings and payouts keep the terms they were
 * made under.
 */
export async function saveTaxSettings(next: TaxSettings, opts: { userId: string, reason: string, basedOn: string | null }) {
  const problems = taxProblems(next)
  if (problems.length) throw createError({ statusCode: 422, statusMessage: problems.map(p => `${p.field}: ${p.message}`).join('; ') })
  const reason = opts.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('platform_setting:taxes'))`)
    const [row] = await tx.select().from(platformSetting).where(eq(platformSetting.key, TAXES_KEY)).limit(1)
    if ((row ? row.updatedAt.toISOString() : null) !== opts.basedOn) throw createError({ statusCode: 409, statusMessage: 'Someone saved the taxes since you opened them. Open them again to see their change.' })
    const before = taxWithDefaults(row?.value)
    const changes = taxDiff(before, next)
    if (!changes.length) throw createError({ statusCode: 400, statusMessage: 'Nothing changed.' })
    const now = new Date()
    if (row) await tx.update(platformSetting).set({ value: next, updatedBy: opts.userId, updatedAt: now }).where(eq(platformSetting.key, TAXES_KEY))
    else await tx.insert(platformSetting).values({ key: TAXES_KEY, value: next, updatedBy: opts.userId, updatedAt: now })
    await tx.insert(settingChange).values({ key: TAXES_KEY, before: row ? before : null, after: next, reason, changedBy: opts.userId })
    return { changes, updatedAt: now.toISOString() }
  })
  cached = null
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: 'taxes.settings_changed', targetType: 'platform_setting', targetId: TAXES_KEY, details: JSON.stringify({ reason, changes: out.changes }) })
  return out
}

/** The changes, newest first, with who and why */
export async function taxSettingsHistory(limit = 50) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, createdAt: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, TAXES_KEY)).orderBy(desc(settingChange.createdAt)).limit(limit)
  return rows.map(r => ({ id: r.id, at: r.createdAt.toISOString(), by: r.by ?? 'Someone', reason: r.reason, changes: taxDiff(taxWithDefaults(r.before), taxWithDefaults(r.after)) }))
}
