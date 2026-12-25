import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import { product, scheduleException, scheduleRule, slot } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { addDaysIso } from '../../shared/utils/quote'
import { slotChanges, slotsFor } from '../../shared/utils/slots'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { BOOKING_RULES } from '../../../booking/shared/utils/bookingRules'

/**
 * Makes each product's slots match its schedule for the next `slotDays` (#34;
 * 120 by default, System → Bookings, #657):
 * nightly for every product with rules, and for one product within a minute
 * of a rule or closed date changing in the back office. One transaction per
 * product. Returns counts only.
 */
export async function syncSlots(productIds?: string[]) {
  const db = getAdminDB()
  const today = new Date().toISOString().slice(0, 10)
  const { slotDays } = await rulesNow(BOOKING_RULES)
  const until = addDaysIso(today, slotDays)
  const products = await db.select({ id: product.id, organizationId: product.organizationId }).from(product)
    .where(productIds?.length ? inArray(product.id, productIds) : undefined)
  const count = { products: 0, inserted: 0, updated: 0, removed: 0, closed: 0 }
  for (const p of products) {
    await db.transaction(async (tx) => {
      // One at a time for a product: a run that read an older schedule must not write after a newer one (#745)
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`slots:${p.id}`}))`)
      const rules = await tx.select().from(scheduleRule).where(eq(scheduleRule.productId, p.id))
      const exceptions = await tx.select().from(scheduleException).where(and(eq(scheduleException.productId, p.id), gte(scheduleException.onDate, today), lt(scheduleException.onDate, until)))
      const have = await tx.select().from(slot).where(and(eq(slot.productId, p.id), gte(slot.onDate, today), lt(slot.onDate, until)))
      const plan = slotsFor(rules, exceptions, today, slotDays)
      const c = slotChanges(plan, have)
      if (c.insert.length) {
        await tx.insert(slot).values(c.insert.map(s => ({ organizationId: p.organizationId, productId: p.id, ...s })))
          .onConflictDoNothing({ target: [slot.productId, slot.onDate, slot.startTime] })
      }
      for (const u of c.update) await tx.update(slot).set({ capacity: u.capacity, closed: u.closed }).where(eq(slot.id, u.id))
      // A slot any hold names (even an expired one) is closed, not deleted: holds keep their history (#35)
      const deleted = c.remove.length
        ? await tx.delete(slot).where(and(inArray(slot.id, c.remove), sql`not exists (select 1 from hold h where h.slot_id = ${slot.id})`)).returning({ id: slot.id })
        : []
      const kept = c.remove.filter(id => !deleted.some(d => d.id === id))
      c.remove = deleted.map(d => d.id)
      c.close.push(...kept)
      if (c.close.length) await tx.update(slot).set({ closed: true }).where(inArray(slot.id, c.close))
      await syncFarSlots(tx, p.id, rules, until)
      count.products += 1
      count.inserted += c.insert.length
      count.updated += c.update.length
      count.removed += c.remove.length
      count.closed += c.close.length
    })
  }
  return count
}

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/**
 * Departures further ahead than slots are made: a booking makes its own there
 * (`ensureSlots()`), so one can outlive the days that made it. Each follows
 * the schedule as the near ones do (kept and closed when somebody has it,
 * gone when nobody does), but none is added: the next booking does that (#745).
 */
async function syncFarSlots(tx: Tx, productId: string, rules: (typeof scheduleRule.$inferSelect)[], until: string) {
  const have = await tx.select().from(slot).where(and(eq(slot.productId, productId), gte(slot.onDate, until)))
  if (!have.length) return
  const exceptions = await tx.select().from(scheduleException).where(and(eq(scheduleException.productId, productId), gte(scheduleException.onDate, until)))
  const c = slotChanges([...new Set(have.map(h => h.onDate))].flatMap(d => slotsFor(rules, exceptions, d, 1)), have)
  for (const u of c.update) await tx.update(slot).set({ capacity: u.capacity, closed: u.closed }).where(eq(slot.id, u.id))
  const gone = c.remove.length
    ? await tx.delete(slot).where(and(inArray(slot.id, c.remove), sql`not exists (select 1 from hold h where h.slot_id = ${slot.id})`)).returning({ id: slot.id })
    : []
  const close = [...c.close, ...c.remove.filter(id => !gone.some(g => g.id === id))]
  if (close.length) await tx.update(slot).set({ closed: true }).where(inArray(slot.id, close))
}

export const SLOT_QUEUE = 'slots.sync'

/**
 * Ask for one product's slots to be remade after its schedule changed. Never
 * fails the request: without the job worker (no database URL) it does it at
 * once, and if that fails the nightly run catches up.
 */
export async function queueSlotSync(productId: string) {
  try {
    const boss = await usePgBoss()
    await boss.send(SLOT_QUEUE, { productIds: [productId] })
  }
  catch {
    await syncSlots([productId]).catch(() => {})
  }
}
