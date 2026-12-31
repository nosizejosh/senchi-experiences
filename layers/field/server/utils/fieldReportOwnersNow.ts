import { asc, eq } from 'drizzle-orm'
import { platformSetting, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesHistory, saveRules } from '~~/server/utils/ruleSettings'
import { PLATFORM_OWNER } from '../../../rules/shared/utils/rulebook'
import { sysAdmins } from '../../../rules/server/utils/rulebook'
import { rulesAsMade, rulesKey } from '../../../shared/shared/utils/ruleSettings'
import { onDuty } from '../../../tripdays/server/utils/dutyRoster'
import { fieldReportOwners, REPORT_DUTY } from '../../shared/utils/fieldReportRules'
import { ROUTED_KINDS, type ReportKind } from '../../shared/utils/fieldReports'

/** Who a scout's report goes to, by its kind (#1108, D495). Someone who is no longer a sys-admin gives theirs back to where it began */
async function reportOwners() {
  const admins = await sysAdmins()
  const group = fieldReportOwners(admins.others, admins.platformOwner)
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, rulesKey(group))).limit(1)
  return { group, owners: rulesAsMade(group, row?.value), updatedAt: row?.updatedAt.toISOString() ?? null }
}
/** `duty`, the platform's owner, or a sys-admin's id. Safety is always duty's */
export const ownerOfKind = async (kind: ReportKind): Promise<string> => kind === 'safety' ? REPORT_DUTY : String((await reportOwners()).owners[kind])
/** The kinds that go to whoever is on duty */
export async function dutyKinds(): Promise<ReportKind[]> {
  const { owners } = await reportOwners()
  return ['safety', ...ROUTED_KINDS.filter(k => owners[k] === REPORT_DUTY)]
}

/** One address: theirs, or whoever is first on duty today; with nobody on, the platform's owner */
export async function ownerEmail(kind: ReportKind, now = new Date()): Promise<string | null> {
  const id = await ownerOfKind(kind)
  const who = id === REPORT_DUTY ? (await onDuty(now.toISOString().slice(0, 10)))[0]?.userId : id === PLATFORM_OWNER ? null : id
  const [u] = who ? await getAdminDB().select({ email: user.email }).from(user).where(eq(user.id, who)).orderBy(asc(user.id)).limit(1) : []
  return u?.email || (process.env.NUXT_SUPER_ADMIN_EMAILS ?? '').split(',')[0]?.trim() || null
}

export async function reportOwnersView() {
  const { group, owners, updatedAt } = await reportOwners()
  return { kinds: group.fields.map(f => ({ key: f.key, label: f.label, owner: String(owners[f.key]) })), people: group.fields.flatMap(f => f.kind === 'choice' ? [f.options] : [])[0] ?? [], updatedAt, history: await rulesHistory(group) }
}
export async function saveReportOwners(next: Record<string, string>, o: { userId: string, reason: string, basedOn: string | null }) {
  return saveRules((await reportOwners()).group, next, o)
}
