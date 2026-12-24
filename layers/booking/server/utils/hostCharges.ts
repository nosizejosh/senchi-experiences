import { and, eq, sql } from 'drizzle-orm'
import { hostCharge, hostChargeTake, payout } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { hostRulesOverTime } from '~~/server/utils/ruleSettings'
import { HOST_CHARGE_RULES } from '../../shared/utils/hostPayRules'
import { subscriptionFor, takeCharges } from '../../shared/utils/hostPay'
import { paidHosts } from './hostStops'

/**
 * A host's subscription to 82Brands (#731, D329). A month is charged once,
 * when it is over, at what was set as it began; the build after it makes the
 * charge and takes it off the host's own payout. Never sent for, never more
 * than the payout has left: what it can't cover waits for the next. Nothing
 * while payouts are switched off or the host is paid another way. The
 * commission is on each stop (`hostStops.ts`).
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** The month before today's, by its first day */
function lastMonth(today: string): string {
  const [y, m] = today.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10)
}

/** Makes last month's charge for each host that owes one, once. Only the month just over, and only when the host was already switched on as it began (payouts themselves switched off meanwhile leave no trace), so switching on never charges for the past. Under the list's lock */
export async function chargeSubscriptions(tx: Tx, orgId: string | null, today: string): Promise<number> {
  const month = lastMonth(today)
  let made = 0
  for (const [host, since] of await paidHosts(tx, orgId)) {
    // Only a month it was paid from the list all through: 82Brands takes nothing for one it paid another way
    if (since > month) continue
    const [h] = (await tx.execute(sql`select host_since from organization where id = ${host}::uuid`)).rows as { host_since: Date | string | null }[]
    const amountPesewas = subscriptionFor(month, { hostSince: h?.host_since ? new Date(h.host_since) : null, at: (await hostRulesOverTime(HOST_CHARGE_RULES, host, tx)).at })
    if (amountPesewas <= 0) continue
    const rows = await tx.insert(hostCharge).values({ organizationId: host, month, amountPesewas }).onConflictDoNothing({ target: [hostCharge.organizationId, hostCharge.month] }).returning({ id: hostCharge.id })
    made += rows.length
  }
  return made
}

/** Works out again what a host's payout still to pay takes of the months owed, the oldest first, after tax. One that failed keeps what it took when it was sent: taking more could leave it with nothing to send, and new stops never join it. Any other payout is left alone. Under the list's lock */
export async function takeSubscription(tx: Tx, payoutId: string): Promise<void> {
  const [p] = await tx.select().from(payout)
    .where(and(eq(payout.id, payoutId), eq(payout.status, 'owed'), sql`${payout.partnerOrganizationId} = ${payout.organizationId}`)).for('update').limit(1)
  if (!p) return
  await tx.delete(hostChargeTake).where(eq(hostChargeTake.payoutId, p.id))
  const charges = (await tx.execute(sql`
    select c.id, c.amount_pesewas - coalesce((select sum(t.amount_pesewas) from host_charge_take t where t.host_charge_id = c.id), 0)::int as remaining
    from host_charge c where c.organization_id = ${p.organizationId}::uuid order by c.month for update of c`)).rows as { id: string, remaining: number }[]
  const take = takeCharges(p.amountPesewas - p.withheldPesewas - p.splitPesewas, charges.map(c => ({ id: c.id, remaining: Number(c.remaining) })))
  if (take.length) await tx.insert(hostChargeTake).values(take.map(t => ({ organizationId: p.organizationId, payoutId: p.id, hostChargeId: t.id, amountPesewas: t.amountPesewas })))
  await tx.update(payout).set({ chargePesewas: take.reduce((n, t) => n + t.amountPesewas, 0) }).where(eq(payout.id, p.id))
}

/** The months a payout has taken, for its page and statement */
export async function chargesOn(db: Tx | Db, payoutId: string): Promise<{ month: string, amountPesewas: number }[]> {
  const r = await db.execute(sql`select to_char(c.month, 'YYYY-MM') as month, t.amount_pesewas from host_charge_take t join host_charge c on c.id = t.host_charge_id where t.payout_id = ${payoutId}::uuid order by c.month`)
  return (r.rows as { month: string, amount_pesewas: number }[]).map(x => ({ month: x.month, amountPesewas: Number(x.amount_pesewas) }))
}

/** Months charged and not taken yet: what the next payouts will cover */
export async function subscriptionOwing(db: Tx | Db, orgId: string): Promise<number> {
  const [r] = (await db.execute(sql`
    select (coalesce((select sum(amount_pesewas) from host_charge where organization_id = ${orgId}::uuid), 0)
      - coalesce((select sum(amount_pesewas) from host_charge_take where organization_id = ${orgId}::uuid), 0))::int as n`)).rows as { n: number }[]
  return Number(r?.n ?? 0)
}
