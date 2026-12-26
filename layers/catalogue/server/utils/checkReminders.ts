import { createHash } from 'node:crypto'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { checkReminder, member, organization, partnerCheck, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { alertTeam } from '~~/server/utils/teamAlert'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { reminderMessage, remindersFor, type CheckTimings, type DueCheck } from '../../shared/utils/checkReminders'
import { checksDue } from './partnerChecks'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'

export const CHECK_REMINDER_QUEUE = 'checks.remind'

/** A host whose email was refused waits this long before the next try (kept in memory: a restart tries again) */
const RETRY_MS = 15 * 60_000
const retryAfter = new Map<string, number>()

/**
 * Who is told for a host (D189): NUXT_ATTENTION_EMAILS if set (D83), else the
 * host's owners, else the super admins that D83 falls back to.
 */
export async function reminderRecipients(hostId: string): Promise<string[]> {
  const valid = (list: string[]) => list.map(s => s.trim()).filter(s => /^[^@\s]+@[^@\s]+$/.test(s))
  const set = valid((process.env.NUXT_ATTENTION_EMAILS || '').split(','))
  if (set.length) return set
  const owners = await getAdminDB().select({ email: user.email }).from(member).innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, hostId), eq(member.role, 'owner')))
  const fromOwners = valid(owners.map(o => o.email))
  if (fromOwners.length) return fromOwners
  return valid((process.env.NUXT_SUPER_ADMIN_EMAILS || '').split(','))
}

/**
 * Each minute (D189, #518): for every host with a partner check running out
 * within 30 days (System → Reminders, #660), raise a row for each reminder it has earned today (once:
 * the key is partner, kind, expiry day and stage), then email whatever has
 * not been told, in one message per host, through the outbox (D88). Nothing
 * about a guest and never the document or the note. Without an address or
 * email set up the rows are marked `none` and not retried; a refused send
 * waits 15 minutes; a check renewed or archived before it was told is
 * marked `none` too. One host's failure never stops the others.
 */
export async function runCheckReminders(now = new Date()): Promise<{ hosts: number, raised: number, told: number, notSent: number }> {
  const db = getAdminDB()
  const today = ghanaToday(now)
  const t = await rulesNow(REMINDER_RULES)
  // Hosts with any check that ends within the window (or just ended): everyone else costs nothing
  const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const hostIds = (await db.selectDistinct({ id: partnerCheck.organizationId }).from(partnerCheck)
    .where(and(isNull(partnerCheck.archivedAt), sql`${partnerCheck.expiresOn} <= ${plus(t.checkWarnDays)}::date`, sql`${partnerCheck.expiresOn} >= ${plus(-t.checkCatchUpDays)}::date`))).map(r => r.id)
  const untoldHosts = (await db.selectDistinct({ id: checkReminder.organizationId }).from(checkReminder).where(isNull(checkReminder.notifiedAt))).map(r => r.id)
  const all = [...new Set([...hostIds, ...untoldHosts])]
  const hosts = all.length
    ? await db.select({ id: organization.id, name: organization.name, slug: organization.slug }).from(organization).where(and(inArray(organization.id, all), eq(organization.isHost, true)))
    : []
  let raised = 0
  let told = 0
  let notSent = 0
  for (const h of hosts) {
    try {
      const { items } = await checksDue(h.id, now)
      const due = new Map<string, DueCheck>()
      for (const i of items) due.set(i.partnerId + i.kind + i.expiresOn, { partnerId: i.partnerId, partnerName: i.partnerName, kind: i.kind, label: i.label, expiresOn: i.expiresOn, products: i.products, stopsAfter: i.stopsAfter })
      const earned = [...due.values()].flatMap(c => remindersFor(c, today, t))
      if (earned.length) {
        const rows = await db.insert(checkReminder).values(earned.map(r => ({
          organizationId: h.id, itemKey: r.key, stage: r.stage, partnerOrganizationId: r.check.partnerId, kind: r.check.kind, expiresOn: r.check.expiresOn
        }))).onConflictDoNothing({ target: [checkReminder.organizationId, checkReminder.itemKey] }).returning({ id: checkReminder.id })
        raised += rows.length
      }
      const r = await tellHost(h, due, today, now, t)
      told += r.told
      notSent += r.notSent
    }
    catch (err) {
      console.error(`[checks] ${h.slug} skipped this run: ${String((err as Error)?.message ?? err).slice(0, 120)}`)
    }
  }
  if (notSent) console.warn(`[checks] ${notSent} reminder(s) marked not sent (no address, email not set up, or the check was renewed first)`)
  return { hosts: hosts.length, raised, told, notSent }
}

/** Sends a host's untold reminders, for checks still out or running out, in one email */
async function tellHost(h: { id: string, name: string, slug: string }, due: Map<string, DueCheck>, today: string, now: Date, t: CheckTimings): Promise<{ told: number, notSent: number }> {
  const db = getAdminDB()
  const untold = await db.select().from(checkReminder)
    .where(and(eq(checkReminder.organizationId, h.id), isNull(checkReminder.notifiedAt)))
    .orderBy(checkReminder.expiresOn, checkReminder.createdAt).limit(200)
  if (!untold.length) return { told: 0, notSent: 0 }
  const mark = (ids: string[], set: Partial<typeof checkReminder.$inferInsert>) => ids.length
    ? db.update(checkReminder).set(set).where(and(eq(checkReminder.organizationId, h.id), inArray(checkReminder.id, ids), isNull(checkReminder.notifiedAt)))
    : Promise.resolve()
  // Still current: the check is still on file with that last day and still earns that reminder today
  const current = untold.filter((u) => {
    const c = due.get(u.partnerOrganizationId + u.kind + u.expiresOn)
    // With the same days the run raised it with (System → Reminders), or a longer window would mark its own rows stale
    return c && remindersFor(c, today, t).some(r => r.stage === u.stage)
  })
  const stale = untold.filter(u => !current.includes(u)).map(u => u.id)
  await mark(stale, { notifiedVia: 'none', notifiedAt: now, notifyError: 'Renewed, archived or no longer due when it was due to be told' })
  if (!current.length) return { told: 0, notSent: stale.length }
  if ((retryAfter.get(h.id) ?? 0) > now.getTime()) return { told: 0, notSent: stale.length }
  const ids = current.map(u => u.id)
  const to = await reminderRecipients(h.id)
  const config = useRuntimeConfig()
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  const msg = reminderMessage(h, current.map(u => ({ stage: u.stage, check: due.get(u.partnerOrganizationId + u.kind + u.expiresOn)! })), base, today, t.checkWarnDays)
  const key = createHash('sha256').update([...ids].sort().join(',')).digest('hex').slice(0, 32)
  await alertTeam({ key: `check:${key}`, title: msg.subject, what: '', path: h.slug, base })
  if (!to.length || !from) {
    await mark(ids, { notifiedVia: 'none', notifiedAt: now, notifyError: 'No address to send from or to' })
    return { told: 0, notSent: stale.length + ids.length }
  }
  const res = await resendInstance.emails.send(
    { from: `${siteBrand().name} <${from}>`, to, subject: brandSubject(msg.subject), text: msg.text },
    { idempotencyKey: `check-${key}` }
  )
  if (res.error) {
    if ((res.error as { name?: string }).name === 'missing_api_key') {
      await mark(ids, { notifiedVia: 'none', notifiedAt: now, notifyError: String(res.error.message).slice(0, 300) })
      return { told: 0, notSent: stale.length + ids.length }
    }
    // Left untold: tried again in 15 minutes
    retryAfter.set(h.id, now.getTime() + RETRY_MS)
    await mark(ids, { notifyError: String(res.error.message).slice(0, 300) })
    console.error(`[checks] email for ${h.slug} refused, trying again in 15 minutes: ${String(res.error.message).slice(0, 120)}`)
    return { told: 0, notSent: stale.length }
  }
  retryAfter.delete(h.id)
  await mark(ids, { notifiedVia: 'email', notifiedAt: now, notifyError: null })
  return { told: ids.length, notSent: stale.length }
}
