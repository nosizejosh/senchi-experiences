import { and, eq, sql } from 'drizzle-orm'
import { auditLog, hostCharge, hostChargeTake, payout } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { hostRulesOverTime } from '~~/server/utils/ruleSettings'
import { HOST_CHARGE_RULES } from '../../shared/utils/hostPayRules'
import { subscriptionFor, takeCharges } from '../../shared/utils/hostPay'
import { paidHosts } from './hostStops'

/**
 * A host's subscription to 82Brands (#731, D329). A month is charged once,
 * when it is over, at what was set as it began; the build after it makes the
 * charge and takes it off the host's own payout. Never sent for, never more
 * than the payout has left: what it can't cover waits for the next. Nothing
 * while payouts are switched off or the host is paid another way. A month
 * charged by mistake is written off with `writeOffMonth()` (#806, D371). The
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
    select c.id, c.amount_pesewas - c.written_off_pesewas - coalesce((select sum(t.amount_pesewas) from host_charge_take t where t.host_charge_id = c.id), 0)::int as remaining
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
    select (coalesce((select sum(amount_pesewas - written_off_pesewas) from host_charge where organization_id = ${orgId}::uuid), 0)
      - coalesce((select sum(amount_pesewas) from host_charge_take where organization_id = ${orgId}::uuid), 0))::int as n`)).rows as { n: number }[]
  return Number(r?.n ?? 0)
}

export interface ChargeMonth {
  /** YYYY-MM */
  month: string
  amountPesewas: number
  /** Taken for good: by a payout being sent, or paid */
  takenPesewas: number
  writtenOffPesewas: number
  /** Not taken for good yet: still to come off, and what a write-off would cover */
  leftPesewas: number
  writeOffReason: string | null
}

/** A host's months of subscription with something still to come off, or written off (#806), newest first */
export async function chargeMonths(db: Tx | Db, orgId: string): Promise<ChargeMonth[]> {
  const r = await db.execute(sql`
    select * from (
      select to_char(c.month, 'YYYY-MM') as month, c.amount_pesewas, c.written_off_pesewas, c.write_off_reason,
        coalesce((select sum(t.amount_pesewas) from host_charge_take t join payout p on p.id = t.payout_id where t.host_charge_id = c.id and ${TAKEN}), 0)::int as taken
      from host_charge c where c.organization_id = ${orgId}::uuid) x
    where written_off_pesewas > 0 or amount_pesewas - written_off_pesewas - taken > 0 order by month desc limit 24`)
  return (r.rows as Array<{ month: string, amount_pesewas: number, written_off_pesewas: number, write_off_reason: string | null, taken: number }>).map(x => ({
    month: x.month, amountPesewas: Number(x.amount_pesewas), takenPesewas: Number(x.taken), writtenOffPesewas: Number(x.written_off_pesewas),
    leftPesewas: Number(x.amount_pesewas) - Number(x.written_off_pesewas) - Number(x.taken), writeOffReason: x.write_off_reason
  }))
}

export class ChargeError extends Error {
  constructor(public statusCode: number, message: string) { super(message) }
}

/** Taken for good: a payout being sent, or paid. One still owed gives a month back, and so does one that failed: nothing went */
const TAKEN = sql`p.status not in ('owed', 'failed')`

/**
 * Writes off what is left of a month a host was charged by mistake (#806,
 * D371): a sys-admin with two-step sign-in, a reason, and the amount they saw
 * (409 if it moved). Never what a payout being sent or paid has taken. Under
 * the list's lock, then the host's payouts still to pay: one being paid or
 * sent now finishes first and what it took counts as taken; otherwise it
 * gives the month back at once. No money moves. Audited in the same
 * transaction, as it can't be undone.
 */
export async function writeOffMonth(org: { id: string, slug: string }, month: string, o: { expectPesewas: number, reason: string, by: string }) {
  return await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)
    await tx.execute(sql`select id from payout where organization_id = ${org.id}::uuid and partner_organization_id = ${org.id}::uuid and status in ('owed', 'failed') order by id for update`)
    const [c] = await tx.select().from(hostCharge).where(and(eq(hostCharge.organizationId, org.id), eq(hostCharge.month, `${month}-01`))).for('update').limit(1)
    if (!c) throw new ChargeError(404, 'This host wasn\'t charged a subscription for that month.')
    const [t] = (await tx.execute(sql`select coalesce(sum(t.amount_pesewas), 0)::int as n from host_charge_take t join payout p on p.id = t.payout_id where t.host_charge_id = ${c.id}::uuid and ${TAKEN}`)).rows as [{ n: number }]
    const left = c.amountPesewas - c.writtenOffPesewas - Number(t.n)
    if (left <= 0) throw new ChargeError(409, c.writtenOffPesewas ? 'What was left of this month is written off already.' : 'A payout that was sent has taken this month, so it can\'t be written off. Pay the host the difference by hand.')
    if (left !== o.expectPesewas) throw new ChargeError(409, 'What is left of this month changed since you looked. Look again before writing it off.')
    await tx.update(hostCharge).set({ writtenOffPesewas: c.writtenOffPesewas + left, writtenOffAt: new Date(), writtenOffBy: o.by, writeOffReason: o.reason }).where(eq(hostCharge.id, c.id))
    // One that failed only gives back: it never takes another month (#731). Its amount is checked again before it is paid
    const failed = (await tx.execute(sql`delete from host_charge_take t using payout p where p.id = t.payout_id and t.host_charge_id = ${c.id}::uuid and p.status = 'failed' returning p.id`)).rows as { id: string }[]
    for (const p of failed) await tx.execute(sql`update payout set charge_pesewas = (select coalesce(sum(amount_pesewas), 0) from host_charge_take where payout_id = ${p.id}::uuid) where id = ${p.id}::uuid`)
    const open = await tx.select({ id: payout.id }).from(payout).where(and(eq(payout.organizationId, org.id), eq(payout.partnerOrganizationId, org.id), eq(payout.status, 'owed'))).orderBy(payout.weekOf, payout.code)
    for (const p of open) await takeSubscription(tx, p.id)
    await tx.insert(auditLog).values({ userId: o.by, category: 'payment', action: 'host_charge.written_off', targetType: 'organization', targetId: org.slug, status: 'success', details: JSON.stringify({ month, amountPesewas: left, takenPesewas: Number(t.n), reason: o.reason }) })
    return { month, writtenOffPesewas: left, takenPesewas: Number(t.n) }
  })
}
