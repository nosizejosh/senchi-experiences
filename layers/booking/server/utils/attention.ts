import { and, eq, isNull, sql } from 'drizzle-orm'
import { moneyAttention } from '~~/server/database/schema'
import type { ATTENTION_KINDS } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { alertTeam } from '~~/server/utils/teamAlert'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { attentionMessage } from '../../shared/utils/attention'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'

export const ATTENTION_QUEUE = 'money.attention'
export type AttentionKind = typeof ATTENTION_KINDS[number]

export interface Attention {
  kind: AttentionKind
  /** Unique per thing, so raising it again does nothing */
  key: string
  bookingCode?: string | null
  reference?: string | null
  amountPesewas?: number | null
  /** One sentence, no personal data */
  detail: string
}

/**
 * Raises money that needs Josh (#313, D83): stores it once (by `key`) and
 * queues the message to him. Never throws: the money step that raised it
 * has already happened, and a missed alert must not undo or retry it.
 */
export async function raiseAttention(a: Attention): Promise<void> {
  try {
    const [row] = await getAdminDB().insert(moneyAttention).values({
      kind: a.kind,
      dedupeKey: a.key,
      bookingCode: a.bookingCode ?? null,
      reference: a.reference ?? null,
      amountPesewas: a.amountPesewas ?? null,
      detail: a.detail.slice(0, 500)
    }).onConflictDoNothing({ target: moneyAttention.dedupeKey }).returning({ id: moneyAttention.id })
    if (!row) return
    await tellAttention(row.id)
  }
  catch (err) {
    console.error(`[attention] Could not raise ${a.kind} (${a.key}): ${(err as Error).message}`)
  }
}

/** Hands an item to the worker that emails it; never throws */
export async function tellAttention(id: string): Promise<void> {
  try {
    const boss = await usePgBoss()
    await boss.send(ATTENTION_QUEUE, { id }, { retryLimit: 5, retryDelay: 60, retryBackoff: true })
  }
  catch {
    await notifyAttention(id).catch(() => {})
  }
}

/**
 * Open items nobody was sent 10 minutes on (#847, D368): the server stopped
 * between writing one and queueing its message, or while Paystack was being
 * asked about a refund that has no booking (its item is written first). One
 * the email service refused has been tried by its own job. Called by the
 * payment sweep.
 */
export async function tellUntold(): Promise<number> {
  const rows = await getAdminDB().select({ id: moneyAttention.id }).from(moneyAttention)
    .where(and(eq(moneyAttention.status, 'open'), isNull(moneyAttention.notifiedAt), isNull(moneyAttention.notifyError), sql`${moneyAttention.createdAt} < now() - interval '10 minutes'`))
    .orderBy(moneyAttention.createdAt).limit(50)
  for (const r of rows) await tellAttention(r.id)
  return rows.length
}

/** Who is told: NUXT_ATTENTION_EMAILS, or the super admins */
export function attentionRecipients(): string[] {
  const list = process.env.NUXT_ATTENTION_EMAILS || process.env.NUXT_SUPER_ADMIN_EMAILS || ''
  return list.split(',').map(s => s.trim()).filter(s => /^[^@\s]+@[^@\s]+$/.test(s))
}

/**
 * Sends one raised item to Josh by email, and to the team's phones when
 * NUXT_ATTENTION_PHONES names any (#715). Without email configured it records why and
 * stops; a refused send throws so the job tries again.
 */
export async function notifyAttention(id: string): Promise<string> {
  const db = getAdminDB()
  const [a] = await db.select().from(moneyAttention).where(eq(moneyAttention.id, id)).limit(1)
  if (!a || a.notifiedAt) return 'nothing to send'
  const to = attentionRecipients()
  const config = useRuntimeConfig()
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  const msg = attentionMessage(a, `${base}/admin/82brands/system/payments`)
  // The team's phones first (#715): once each, so a refused email tried again doesn't repeat them
  await alertTeam({ key: `money:${id}`, title: msg.title, what: msg.what, path: '82brands/system/payments', base })
  if (!to.length || !from) {
    await db.update(moneyAttention).set({ notifiedVia: 'none', notifiedAt: new Date(), notifyError: 'No address to send from or to' }).where(eq(moneyAttention.id, id))
    return 'not sent: no address'
  }
  const res = await resendInstance.emails.send({ from: `${siteBrand().name} <${from}>`, to, subject: brandSubject(msg.subject), text: msg.text })
  if (res.error) {
    if ((res.error as { name?: string }).name === 'missing_api_key') {
      await db.update(moneyAttention).set({ notifiedVia: 'none', notifiedAt: new Date(), notifyError: res.error.message }).where(eq(moneyAttention.id, id))
      return 'not sent: email is not configured'
    }
    await db.update(moneyAttention).set({ notifyError: String(res.error.message).slice(0, 300) }).where(eq(moneyAttention.id, id))
    throw new Error(`Email refused: ${res.error.message}`)
  }
  await db.update(moneyAttention).set({ notifiedVia: 'email', notifiedAt: new Date(), notifyError: null }).where(eq(moneyAttention.id, id))
  return 'emailed'
}
