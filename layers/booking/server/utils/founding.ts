import { randomBytes } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { promoCode, settingChange } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { foundingCode, foundingUntil } from '../../shared/utils/codes'
import { foundingStays } from '../../../catalogue/server/utils/planQuote'
import { getCodeSettings } from './codeSettings'
import { BookingError } from './submitBooking'

/**
 * Founding guests' invitations (#65, D282): codes on the offer-code table,
 * one booking each, whose money off comes from the settings. Nothing is kept
 * about who was invited: that list is Josh's own.
 */

/** One booking at a time takes a founding stay, over every invitation, so the cap can't be passed */
export const lockFounding = (tx: Pick<ReturnType<typeof getAdminDB>, 'execute'>) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('founding-stays'))`)

/** Every invitation, newest first, with the booking that used it, and how many founding stays are taken */
export async function listFounding() {
  const db = getAdminDB()
  const f = (await getCodeSettings({ fresh: true })).settings.founding
  const rows = (await db.execute(sql`
    select c.code, c.active, c.created_at,
      (select b.code from booking b where b.promo_code = c.code and b.status not in ('expired', 'requested') order by b.created_at desc limit 1) as booking,
      (select b.status from booking b where b.promo_code = c.code and b.status not in ('expired', 'requested') order by b.created_at desc limit 1) as status
    from promo_code c where c.founding order by c.created_at desc, c.code limit 500`)).rows as Array<{ code: string, active: boolean, created_at: string | Date, booking: string | null, status: string | null }>
  return {
    settings: { enabled: f.enabled, percentOff: f.percentOff, startsOn: f.startsOn, until: foundingUntil(f), weeks: f.weeks, maxStays: f.maxStays, asks: f.asks },
    stays: await foundingStays(db),
    codes: rows.map(r => ({ code: r.code, active: r.active, since: new Date(r.created_at).toISOString().slice(0, 10), booking: r.booking, status: r.status }))
  }
}

/** Makes invitations to send by hand: random codes, each for one booking */
export async function makeFounding(count: number, opts: { userId: string, reason: string }): Promise<string[]> {
  const codes: string[] = []
  await getAdminDB().transaction(async (tx) => {
    while (codes.length < count) {
      const code = foundingCode(randomBytes(6))
      const [row] = await tx.insert(promoCode).values({ code, label: 'Founding guest', amounts: {}, maxUses: 1, founding: true, editedAt: new Date() }).onConflictDoNothing({ target: promoCode.code }).returning({ code: promoCode.code })
      if (row) codes.push(row.code)
    }
    await tx.insert(settingChange).values({ key: 'founding:invitations', before: null, after: { made: codes }, reason: opts.reason, changedBy: opts.userId })
  })
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: 'founding.invited', targetType: 'promo_code', targetId: codes[0]!, details: JSON.stringify({ made: codes.length, reason: opts.reason }) })
  return codes
}

/** Turns one invitation off (or on again). A booking already made with it keeps its price */
export async function setFounding(code: string, active: boolean, opts: { userId: string, reason: string }) {
  await getAdminDB().transaction(async (tx) => {
    const [row] = await tx.select({ founding: promoCode.founding, active: promoCode.active }).from(promoCode).where(eq(promoCode.code, code)).for('update').limit(1)
    if (!row?.founding) throw new BookingError(404, 'Invitation not found')
    if (row.active === active) throw new BookingError(409, active ? 'That invitation is already on.' : 'That invitation is already off.')
    await tx.update(promoCode).set({ active }).where(eq(promoCode.code, code))
    await tx.insert(settingChange).values({ key: `founding:${code}`, before: { active: row.active }, after: { active }, reason: opts.reason, changedBy: opts.userId })
  })
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: active ? 'founding.on' : 'founding.off', targetType: 'promo_code', targetId: code, details: JSON.stringify({ reason: opts.reason }) })
}
