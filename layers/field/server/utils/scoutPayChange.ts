import { and, desc, eq, gte, inArray } from 'drizzle-orm'
import { affiliate, payout, scoutPayLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { rewithholdAffiliate } from '../../../booking/server/utils/payoutList'
import { clawBackUntil, type ClawBackWhy } from '../../shared/utils/scoutPay'
import { SCOUT_PAY_RULES } from '../../shared/utils/scoutPayRules'
import { earnedSince, lockFees, lockPayoutList, putScoutPayOn } from './scoutPay'

/**
 * What a sys-admin with two-step sign-in changes about a scout's pay (#1107,
 * D503): takes a fee back, undoes one taken back by mistake (#1332, D537), and
 * says where the scout is paid. None moves money. The routes ask who is there.
 */
const refuse = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

/**
 * Takes back the fee for one partner, once, inside the days the setting gives.
 * It comes off a payout still to pay when there is enough on it (one whose
 * transfer failed is still to pay), else the next. A payout sent or paid never changes. The amount is the fee's own.
 */
export async function takeBackFee(by: string, lineId: string, given: { why: ClawBackWhy, expectPesewas: number, note: string | null }) {
  const { clawBackDays } = await rulesNow(SCOUT_PAY_RULES)
  return await getAdminDB().transaction(async (tx) => {
    // A build or a payment of the list finishes first, so nobody pays what is being taken off
    await lockPayoutList(tx)
    const [fee] = await tx.select().from(scoutPayLine).where(eq(scoutPayLine.id, lineId)).for('update').limit(1)
    if (!fee || fee.kind !== 'partner') throw refuse(404, 'No such fee')
    if (fee.amountPesewas !== given.expectPesewas) throw refuse(409, 'The amount isn\'t the one you were shown. Reload the page.')
    const until = clawBackUntil(fee.onDate, clawBackDays)
    if (new Date().toISOString().slice(0, 10) > until) throw refuse(409, `A fee can be taken back for ${clawBackDays} days. This one's ended on ${until}.`)
    const [back] = await tx.insert(scoutPayLine).values({
      organizationId: fee.organizationId, affiliateId: fee.affiliateId, kind: 'claw_back', onDate: new Date().toISOString().slice(0, 10), amountPesewas: -fee.amountPesewas,
      verifyId: fee.verifyId, prospectId: fee.prospectId, partnerOrganizationId: fee.partnerOrganizationId, takesBackId: fee.id, why: given.why, createdBy: by
    }).onConflictDoNothing({ target: scoutPayLine.takesBackId }).returning({ id: scoutPayLine.id })
    if (!back) throw refuse(409, 'This fee was taken back already.')
    // Mark paid and Pay now take the payout's row, not the list's lock: wait for it, and read what it is now
    const [open] = await tx.select({ id: payout.id, code: payout.code, amountPesewas: payout.amountPesewas }).from(payout)
      .where(and(eq(payout.organizationId, fee.organizationId), eq(payout.affiliateId, fee.affiliateId), inArray(payout.status, ['owed', 'failed']), gte(payout.amountPesewas, fee.amountPesewas)))
      .orderBy(desc(eq(payout.status, 'owed')), desc(payout.createdAt)).for('update').limit(1)
    const off = !!open
    if (off) {
      await putScoutPayOn(tx, open.id, [back.id])
      await rewithholdAffiliate(tx, fee.affiliateId, true)
    }
    await trace({ action: 'scout_pay.taken_back', userId: by, subject: { type: 'affiliate', id: fee.affiliateId }, facts: { line: fee.id, why: given.why, amountPesewas: fee.amountPesewas, ...(off ? { reference: open.code } : {}) }, words: { reason: given.note } }, tx)
    return { ok: true, payout: off ? open.code : null }
  })
}

/**
 * Undoes a fee taken back by mistake (#1332, D537), while the line that took
 * it is on no payout, or on one still to pay. That line goes, and with it all
 * that followed from it: the fee stands, its payout and tax are worked out
 * again, and it can be taken back once more inside its days. Who undid it, why
 * and how much stay in the event log. A payout sent or paid never changes:
 * then it is paid back by hand.
 */
export async function undoTakeBack(by: string, lineId: string, reason: string) {
  return await getAdminDB().transaction(async (tx) => {
    // A build or a payment of the list finishes first, as when it was taken
    await lockPayoutList(tx)
    const [back] = await tx.select().from(scoutPayLine).where(eq(scoutPayLine.id, lineId)).for('update').limit(1)
    if (!back || back.kind !== 'claw_back') throw refuse(404, 'No such fee taken back, or it was undone already. Reload the page.')
    // Mark paid and Pay now take the payout's row, not the list's lock: wait for it, and read what it is now
    const [on] = back.payoutId ? await tx.select({ id: payout.id, code: payout.code, status: payout.status }).from(payout).where(eq(payout.id, back.payoutId)).for('update').limit(1) : []
    if (on && !['owed', 'failed'].includes(on.status)) throw refuse(409, `It came off ${on.code}, which was sent or paid already. Pay the scout back by hand.`)
    // No pack passes its call meanwhile, or one business would earn two fees
    await lockFees(tx, back.organizationId)
    if (await earnedSince(tx, back.organizationId, back)) throw refuse(409, 'The fee for this business was earned again since, so this one stays taken back.')
    await tx.delete(scoutPayLine).where(eq(scoutPayLine.id, back.id))
    if (on) {
      await putScoutPayOn(tx, on.id, [])
      await rewithholdAffiliate(tx, back.affiliateId, true)
    }
    await trace({ action: 'scout_pay.take_back_undone', userId: by, subject: { type: 'affiliate', id: back.affiliateId }, facts: { line: back.takesBackId, why: back.why, amountPesewas: -back.amountPesewas, ...(on ? { reference: on.code } : {}) }, words: { reason } }, tx)
    return { ok: true, payout: on?.code ?? null }
  })
}

/** Paystack's recipient code for the scout's mobile money, as an affiliate's (D228): never the number */
export async function setScoutAccount(by: string, affiliateId: string, code: string) {
  return await getAdminDB().transaction(async (tx) => {
    await lockPayoutList(tx)
    const [row] = await tx.select({ was: affiliate.payoutRecipientRef }).from(affiliate).where(eq(affiliate.id, affiliateId)).for('update').limit(1)
    if (!row || !await tx.$count(scoutPayLine, eq(scoutPayLine.affiliateId, affiliateId))) throw refuse(404, 'No such scout')
    await tx.update(affiliate).set({ payoutRecipientRef: code }).where(eq(affiliate.id, affiliateId))
    await trace({ action: 'scout_pay.account_set', userId: by, subject: { type: 'affiliate', id: affiliateId }, facts: { replaced: !!row.was } }, tx)
    return { ok: true }
  })
}
