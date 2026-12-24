import { and, desc, eq } from 'drizzle-orm'
import { partnership, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'

/** One partner's own time to answer (#677, D280), kept on its agreement; its changes sit in the settings history under this key */
const historyKey = (partnershipId: string) => `partnership.answer_hours@${partnershipId}`
export const partnerHoursWords = (h: number | null) => h == null ? 'the host\'s window' : `${h} ${h === 1 ? 'hour' : 'hours'}`

/**
 * Saves it as a business rule (D267): under the agreement's lock, the value
 * read must still be there (409), with a reason, in the history and the
 * audit log. The route checks who and the bounds. Forward only: an ask
 * already made keeps the deadline stored on it.
 */
export async function savePartnerHours(hostId: string, partnershipId: string, hours: number | null, opts: { was: number | null, reason: string, userId: string }) {
  await getAdminDB().transaction(async (tx) => {
    const [deal] = await tx.select({ hours: partnership.answerHours }).from(partnership)
      .where(and(eq(partnership.id, partnershipId), eq(partnership.hostOrganizationId, hostId))).for('update').limit(1)
    if (!deal) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })
    if (deal.hours !== opts.was) throw createError({ statusCode: 409, statusMessage: 'Someone changed this partner\'s time to answer since you opened it. Open it again to see their change.' })
    if (deal.hours === hours) throw createError({ statusCode: 400, statusMessage: 'Nothing changed.' })
    await tx.update(partnership).set({ answerHours: hours }).where(eq(partnership.id, partnershipId))
    await tx.insert(settingChange).values({ key: historyKey(partnershipId), before: { hours: deal.hours }, after: { hours }, reason: opts.reason, changedBy: opts.userId })
  })
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: 'partner.answer_hours_changed', targetType: 'partnership', targetId: partnershipId, details: JSON.stringify({ reason: opts.reason, changes: `${partnerHoursWords(opts.was)} → ${partnerHoursWords(hours)}` }) })
}

/** Its changes, newest first, with who and why */
export async function partnerHoursHistory(partnershipId: string) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, at: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, historyKey(partnershipId))).orderBy(desc(settingChange.createdAt)).limit(30)
  const words = (v: unknown) => partnerHoursWords((v as { hours: number | null } | null)?.hours ?? null)
  return rows.map(r => ({ id: r.id, at: r.at.toISOString(), by: r.by ?? 'Someone', reason: r.reason, before: words(r.before), after: words(r.after) }))
}
