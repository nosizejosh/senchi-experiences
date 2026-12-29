import { asc, eq, isNull } from 'drizzle-orm'
import { activityAlert } from '../../../../server/database/schema'
import { getAdminDB } from '../../../../server/utils/db-admin'
import { resendInstance } from '../../../../server/utils/drivers'
import { alertTeam } from '../../../../server/utils/teamAlert'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'
import { activityAlertWords, alertPath, type ActivityAlertKind } from '../../shared/utils/activityAlerts'

/**
 * What the team is told about the log (#1035, D425): once each, by `key`, to
 * the attention addresses and phones (D83, D339), through the outbox. Counts
 * and days only.
 */

/** Keeps it; true when it is new. Sent by `tellActivityAlerts()`, so a refused email is tried again */
export async function raiseActivityAlert(a: { key: string, kind: ActivityAlertKind, day: string, count: number, usual: number | null }): Promise<boolean> {
  return (await getAdminDB().insert(activityAlert).values(a).onConflictDoNothing({ target: activityAlert.key }).returning({ id: activityAlert.id })).length > 0
}

/** Those nobody was told yet, one email each. A refused one waits for the next run */
export async function tellActivityAlerts(): Promise<number> {
  const db = getAdminDB()
  const waiting = await db.select().from(activityAlert).where(isNull(activityAlert.notifiedAt)).orderBy(asc(activityAlert.createdAt)).limit(20)
  if (!waiting.length) return 0
  const config = useRuntimeConfig()
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  const to = attentionRecipients()
  let told = 0
  for (const a of waiting) {
    const { title, what } = activityAlertWords(a)
    const path = alertPath(a.kind, a.day)
    const mark = (set: Partial<typeof activityAlert.$inferInsert>) => db.update(activityAlert).set(set).where(eq(activityAlert.id, a.id))
    // The team's phones first (#715): once each, so a refused email tried again doesn't repeat them
    await alertTeam({ key: `activity:${a.id}`, title, what, path, base })
    if (!to.length || !from) {
      await mark({ notifiedVia: 'none', notifiedAt: new Date(), notifyError: 'No address to send from or to' })
      continue
    }
    const res = await resendInstance.emails.send({ from: `${siteBrand().name} <${from}>`, to, subject: brandSubject(title), text: `${what}\n\n${base}/admin/${path}\n` }, { idempotencyKey: `activity-${a.id}` })
    if (!res.error) {
      await mark({ notifiedVia: 'email', notifiedAt: new Date(), notifyError: null })
      told++
    }
    else if ((res.error as { name?: string }).name === 'missing_api_key') await mark({ notifiedVia: 'none', notifiedAt: new Date(), notifyError: String(res.error.message).slice(0, 300) })
    else await mark({ notifyError: String(res.error.message).slice(0, 300) })
  }
  return told
}
