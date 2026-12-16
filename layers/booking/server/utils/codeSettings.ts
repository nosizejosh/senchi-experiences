import { desc, eq, like, sql } from 'drizzle-orm'
import { platformSetting, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { settingsDiff, settingsProblems, withDefaults, type CodeSettings } from '../../shared/utils/codes'
import { BookingError } from './submitBooking'

export const CODES_KEY = 'codes'

/** The gift card, referral and affiliate settings (D170, D171), over their first values */
export async function getCodeSettings(opts: { fresh?: boolean } = {}): Promise<{ settings: CodeSettings, updatedAt: string | null }> {
  // Guest pages read these on every load: kept for 15 seconds in this process, and dropped on a save here
  if (!opts.fresh && cached && Date.now() - cached.at < 15_000) return structuredClone(cached.value)
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, CODES_KEY)).limit(1)
  const value = { settings: withDefaults(row?.value), updatedAt: row ? row.updatedAt.toISOString() : null }
  cached = { at: Date.now(), value }
  return structuredClone(value)
}
let cached: { at: number, value: { settings: CodeSettings, updatedAt: string | null } } | null = null

/**
 * Saves the settings (D170, D171): a sys-admin with two-step sign-in (the
 * route checks), a reason, every value inside its bounds (422 with each
 * problem), and `basedOn` the version they read (409 if someone saved
 * since). One save at a time; the change and its reason go to the history
 * and the audit log. Changes apply forward only: cards and bookings copy
 * the terms they were made under.
 */
export async function saveCodeSettings(next: CodeSettings, opts: { userId: string, reason: string, basedOn: string | null }) {
  const problems = settingsProblems(next)
  if (problems.length) throw new BookingError(422, problems.map(p => `${p.field}: ${p.message}`).join('; '))
  const reason = opts.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw new BookingError(400, 'Say why, in a few words (up to 300 characters).')
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('platform_setting:codes'))`)
    const [row] = await tx.select().from(platformSetting).where(eq(platformSetting.key, CODES_KEY)).limit(1)
    const current = row ? row.updatedAt.toISOString() : null
    if (current !== opts.basedOn) throw new BookingError(409, 'Someone saved the settings since you opened them. Open them again to see their change.')
    const before = withDefaults(row?.value)
    const changes = settingsDiff(before, next)
    if (!changes.length) throw new BookingError(400, 'Nothing changed.')
    const now = new Date()
    if (row) await tx.update(platformSetting).set({ value: next, updatedBy: opts.userId, updatedAt: now }).where(eq(platformSetting.key, CODES_KEY))
    else await tx.insert(platformSetting).values({ key: CODES_KEY, value: next, updatedBy: opts.userId, updatedAt: now })
    await tx.insert(settingChange).values({ key: CODES_KEY, before: row ? before : null, after: next, reason, changedBy: opts.userId })
    return { changes, updatedAt: now.toISOString() }
  })
  cached = null
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: 'codes.settings_changed', targetType: 'platform_setting', targetId: CODES_KEY, details: JSON.stringify({ reason, changes: out.changes }) })
  return out
}

/**
 * Offer code and affiliate changes (D171), newest first: which code or
 * affiliate, who, why, and each field that changed. Never a payout recipient
 * code, only that it changed.
 */
export async function codeChangeHistory(prefix: 'promo:' | 'affiliate:', limit = 50) {
  const rows = await getAdminDB().select({ id: settingChange.id, key: settingChange.key, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, createdAt: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(like(settingChange.key, `${prefix}%`)).orderBy(desc(settingChange.createdAt)).limit(limit)
  const skip = new Set(['id', 'createdAt', 'updatedAt', 'editedAt', 'created_at', 'updated_at', 'edited_at'])
  return rows.map((r) => {
    const before = (r.before ?? {}) as Record<string, unknown>
    const after = (r.after ?? {}) as Record<string, unknown>
    const changes = Object.keys(after).filter(k => !skip.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
      .map(k => ({ field: k, before: k === 'payoutRecipientRef' ? (before[k] ? 'on file' : null) : before[k] ?? null, after: k === 'payoutRecipientRef' ? (after[k] ? 'changed' : null) : after[k] }))
    return { id: r.id, what: String(after.code ?? after.slug ?? after.name ?? r.key.split(':')[1]), at: r.createdAt.toISOString(), by: r.by ?? 'Someone', reason: r.reason, added: !r.before, changes }
  })
}

/** The last changes, newest first, with who made them and why */
export async function codeSettingsHistory(limit = 50) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, createdAt: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, CODES_KEY)).orderBy(desc(settingChange.createdAt)).limit(limit)
  return rows.map(r => ({
    id: r.id,
    at: r.createdAt.toISOString(),
    by: r.by ?? 'Someone',
    reason: r.reason,
    changes: settingsDiff(withDefaults(r.before), withDefaults(r.after))
  }))
}
