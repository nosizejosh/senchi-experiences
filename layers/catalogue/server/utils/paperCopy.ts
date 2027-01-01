import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { partnerProfile, partnership, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { copyNeeded, PAPER_COPY_RULES, paperCopyWords, type PaperCopyOwn } from '../../shared/utils/paperCopyRules'

/**
 * The photo or scan of a paper agreement (#1436, D538): whose needs one, and
 * the exception a sys-admin makes for one partner, kept on its agreement with
 * its changes in the settings history. docs/code/91-scout-pay-and-signing.md
 */
const historyKey = (partnershipId: string) => `partnership.paper_copy@${partnershipId}`

/** Which of these agreements can't count by their day alone: one needs a copy, and there is none */
export async function withoutCopy(deals: string[]): Promise<Set<string>> {
  if (!deals.length) return new Set()
  const rules = await rulesNow(PAPER_COPY_RULES)
  const rows = await getAdminDB().select({ id: partnership.id, own: partnership.paperCopy, kind: partnerProfile.partnerType }).from(partnership)
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, partnership.partnerOrganizationId)).where(and(inArray(partnership.id, deals), isNull(partnership.agreementFileId)))
  return new Set(rows.filter(r => copyNeeded(r.own, r.kind, rules)).map(r => r.id))
}

/** As the event log shows it: yes, no, or nothing for its kind's answer */
const yes = (own: string | null) => own === null ? null : own === 'needed'

/** Saves the exception as a business rule (D267): under the agreement's lock, the value read still there, with a reason, in the history and the event log. The route asks who */
export async function savePaperCopy(hostId: string, partnershipId: string, own: PaperCopyOwn | null, opts: { was: PaperCopyOwn | null, reason: string, userId: string }) {
  await getAdminDB().transaction(async (tx) => {
    const [deal] = await tx.select({ own: partnership.paperCopy }).from(partnership).where(and(eq(partnership.id, partnershipId), eq(partnership.hostOrganizationId, hostId))).for('update').limit(1)
    if (!deal) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })
    if (deal.own !== opts.was) throw createError({ statusCode: 409, statusMessage: 'Someone changed this since you opened it. Open the page again to see their change.' })
    if (deal.own === own) throw createError({ statusCode: 400, statusMessage: 'Nothing changed.' })
    await tx.update(partnership).set({ paperCopy: own }).where(eq(partnership.id, partnershipId))
    await tx.insert(settingChange).values({ key: historyKey(partnershipId), before: { own: deal.own }, after: { own }, reason: opts.reason, changedBy: opts.userId })
    await trace({ action: 'partner.paper_copy_changed', level: 'platform', userId: opts.userId, subject: { type: 'partnership', id: partnershipId }, change: [{ field: 'copyNeeded', before: yes(deal.own), after: yes(own) }], words: { reason: opts.reason } }, tx)
  })
}

/** Its changes, newest first, with who and why */
export async function paperCopyHistory(partnershipId: string) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, at: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy)).where(eq(settingChange.key, historyKey(partnershipId))).orderBy(desc(settingChange.createdAt)).limit(30)
  const words = (v: unknown) => paperCopyWords((v as { own: string | null } | null)?.own ?? null)
  return rows.map(r => ({ id: r.id, at: r.at.toISOString(), by: r.by ?? 'Someone', reason: r.reason, before: words(r.before), after: words(r.after) }))
}
