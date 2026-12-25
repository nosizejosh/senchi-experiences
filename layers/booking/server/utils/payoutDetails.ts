import { and, eq, inArray, sql } from 'drizzle-orm'
import { hostPayoutAccount, member, organization, partnerProfile, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { resendInstance } from '~~/server/utils/drivers'
import { safeSubject, sendStatus } from '~~/server/utils/outbox'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { usePayoutService } from '../../../payments/server/utils/payouts'
import { receiptSettings } from '../../shared/utils/receipt'
import { momoNumber, payoutHint } from '../../shared/utils/splitCheckout'
import { PARTNER_PAYOUT_RULES } from '../../shared/utils/partnerPayoutRules'
import { PayoutError } from './payoutList'

/**
 * The mobile money a partner is paid to (#46, #67, D290). Set by the partner's
 * own owners and admins, or by a sys-admin for them, always with two-step
 * sign-in (the routes). The number goes to Paystack only: we keep its codes
 * (a transfer recipient for the Monday list, a subaccount for shares at
 * checkout) and the last three digits, so a person can recognise it.
 * A host has its own account the same way for its own stays and experiences
 * (#730, D328), apart from the one it has as a partner of another host.
 */
export interface PayoutAccount { name: string, phone: string, network: 'MTN' | 'Telecel' | 'AT' }

export async function payoutDetails(partnerId: string) {
  const [p] = await getAdminDB().select({ ref: partnerProfile.payoutRecipientRef, hint: partnerProfile.payoutHint, changedAt: partnerProfile.payoutChangedAt, usableFrom: partnerProfile.payoutUsableFrom })
    .from(partnerProfile).where(eq(partnerProfile.organizationId, partnerId)).limit(1)
  return {
    set: !!p?.ref,
    hint: p?.ref ? p.hint : null,
    changedAt: p?.ref ? p.changedAt?.toISOString() ?? null : null,
    /** Only while the wait after a change is still running */
    usableFrom: p?.usableFrom && p.usableFrom.getTime() > Date.now() ? p.usableFrom.toISOString() : null
  }
}

/**
 * Registers the account with Paystack and swaps it in. A partner's own change
 * of an account it already had waits System → Payments' hours before money
 * goes to it (`payoutHoldUntil`), and its owners and admins are told by email, so a
 * stolen login is noticed before it is paid. A new subaccount is made each
 * time, never the old one re-pointed: a checkout already open pays the
 * account it was opened with.
 */
export async function savePayoutAccount(o: { partnerId: string, account: PayoutAccount, by: string, self: boolean }) {
  const service = usePayoutService()
  if (!service.enabled) throw new PayoutError(409, 'Payouts through Paystack are switched off (NUXT_PAYOUTS_ENABLED).')
  const phone = momoNumber(o.account.phone)
  if (!phone) throw new PayoutError(400, 'Give a Ghana mobile-money number, like 024 123 4567.')
  const db = getAdminDB()
  const [org] = await db.select({ id: partnerProfile.id, name: organization.name }).from(organization)
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, organization.id)).where(eq(organization.id, o.partnerId)).limit(1)
  if (!org?.id) throw new PayoutError(409, o.self ? 'Your partner profile isn\'t set up yet. Ask 82Brands to add it.' : 'Add the partner\'s profile in the catalogue first.')
  const input = { name: o.account.name, phone, network: o.account.network, country: 'GH' }
  let recipient: string
  let subaccount: string | null = null
  try {
    recipient = (await service.createRecipient(input)).recipientCode
  }
  catch (err) {
    throw new PayoutError(502, `Paystack refused the account: ${safeSubject((err as Error).message)}`)
  }
  // Without a subaccount the partner is still paid, from the list: say so in the audit, never fail the save
  let split: string = 'ready'
  try {
    subaccount = await service.createSubaccount({ ...input, businessName: org.name })
    if (!subaccount) split = 'not offered by this gateway'
  }
  catch (err) {
    split = `refused: ${safeSubject((err as Error).message)}`
  }
  const hint = payoutHint(o.account.network, phone)
  const holdHours = o.self ? (await rulesNow(PARTNER_PAYOUT_RULES)).changeHoldHours : 0
  const saved = await db.transaction(async (tx) => {
    const [was] = (await tx.execute(sql`select payout_recipient_ref as ref from partner_profile where id = ${org.id}::uuid for update`)).rows as { ref: string | null }[]
    const now = new Date()
    const usableFrom = was?.ref && holdHours > 0 ? new Date(now.getTime() + holdHours * 3_600_000) : now
    await tx.update(partnerProfile).set({ payoutMethod: 'mobile_money', payoutRecipientRef: recipient, payoutSubaccountRef: subaccount, payoutHint: hint, payoutChangedAt: now, payoutUsableFrom: usableFrom })
      .where(eq(partnerProfile.id, org.id!))
    return { replaced: !!was?.ref, usableFrom }
  })
  await logAuditEvent({ userId: o.by, category: 'payment', action: 'payout.recipient_registered', targetType: 'organization', targetId: o.partnerId, details: JSON.stringify({ network: o.account.network, by: o.self ? 'partner' : 'sys-admin', replaced: saved.replaced, usableFrom: saved.usableFrom.toISOString(), split }) })
  await tellPartner(o.partnerId, { hint, replaced: saved.replaced, usableFrom: saved.usableFrom }).catch(err => console.error(`[payouts] Could not tell the partner about its account: ${safeSubject((err as Error).message)}`))
  return { registered: true, splitReady: !!subaccount, ...await payoutDetails(o.partnerId) }
}

export async function hostPayoutDetails(hostId: string) {
  const [a] = await getAdminDB().select({ hint: hostPayoutAccount.hint, changedAt: hostPayoutAccount.changedAt, usableFrom: hostPayoutAccount.usableFrom }).from(hostPayoutAccount).where(eq(hostPayoutAccount.organizationId, hostId)).limit(1)
  return { set: !!a, hint: a?.hint ?? null, changedAt: a?.changedAt.toISOString() ?? null, usableFrom: a && a.usableFrom.getTime() > Date.now() ? a.usableFrom.toISOString() : null }
}

/**
 * The same for a host's own stays and experiences (#730, D328): a transfer
 * recipient only, because a host's own stops are never split at checkout. A
 * change the host makes itself waits as a partner's does, and its owners and
 * admins are emailed.
 */
export async function saveHostPayoutAccount(o: { hostId: string, account: PayoutAccount, by: string, self: boolean }) {
  const service = usePayoutService()
  if (!service.enabled) throw new PayoutError(409, 'Payouts through Paystack are switched off (NUXT_PAYOUTS_ENABLED).')
  const phone = momoNumber(o.account.phone)
  if (!phone) throw new PayoutError(400, 'Give a Ghana mobile-money number, like 024 123 4567.')
  let recipient: string
  try {
    recipient = (await service.createRecipient({ name: o.account.name, phone, network: o.account.network, country: 'GH' })).recipientCode
  }
  catch (err) {
    throw new PayoutError(502, `Paystack refused the account: ${safeSubject((err as Error).message)}`)
  }
  const hint = payoutHint(o.account.network, phone)
  const holdHours = o.self ? (await rulesNow(PARTNER_PAYOUT_RULES)).changeHoldHours : 0
  const saved = await getAdminDB().transaction(async (tx) => {
    // The organisation's row is the lock: two first saves can't both think they are the first
    await tx.execute(sql`select id from organization where id = ${o.hostId}::uuid for update`)
    const [was] = await tx.select({ id: hostPayoutAccount.id }).from(hostPayoutAccount).where(eq(hostPayoutAccount.organizationId, o.hostId)).limit(1)
    const now = new Date()
    const usableFrom = was && holdHours > 0 ? new Date(now.getTime() + holdHours * 3_600_000) : now
    const set = { recipientRef: recipient, hint, changedAt: now, usableFrom }
    await tx.insert(hostPayoutAccount).values({ organizationId: o.hostId, ...set }).onConflictDoUpdate({ target: hostPayoutAccount.organizationId, set })
    return { replaced: !!was, usableFrom }
  })
  await logAuditEvent({ userId: o.by, category: 'payment', action: 'payout.recipient_registered', targetType: 'organization', targetId: o.hostId, details: JSON.stringify({ network: o.account.network, as: 'host', by: o.self ? 'host' : 'sys-admin', replaced: saved.replaced, usableFrom: saved.usableFrom.toISOString() }) })
  await tellPartner(o.hostId, { hint, replaced: saved.replaced, usableFrom: saved.usableFrom }).catch(err => console.error(`[payouts] Could not tell the host about its account: ${safeSubject((err as Error).message)}`))
  return { registered: true, ...await hostPayoutDetails(o.hostId) }
}

/** The email to every owner and admin of the partner or host: an account set or changed, through the outbox (D88) */
async function tellPartner(partnerId: string, a: { hint: string, replaced: boolean, usableFrom: Date }) {
  const db = getAdminDB()
  const s = receiptSettings()
  const to = (await db.select({ email: userTable.email }).from(member).innerJoin(userTable, eq(userTable.id, member.userId))
    .where(and(eq(member.organizationId, partnerId), inArray(member.role, ['owner', 'admin'])))).map(m => m.email).filter(Boolean)
  let status = 'no_address'
  if (to.length && s.missing.length) status = 'not_configured'
  else if (to.length) {
    const waits = a.usableFrom.getTime() > Date.now()
    const when = `${a.usableFrom.toISOString().slice(0, 16).replace('T', ' ')} Ghana time`
    const res = await resendInstance.emails.send({
      from: `${s.brand.name} <${s.from}>`,
      to,
      subject: a.replaced ? 'Your payout account was changed' : 'Your payout account is set',
      text: [
        `${a.replaced ? 'The mobile money we pay you to was changed to' : 'We will pay you to'} ${a.hint}.`,
        ...(waits ? [`Nothing is paid to it before ${when}.`] : []),
        '',
        'If this wasn\'t someone on your team, tell us now by replying to this email, and change your password.'
      ].join('\n')
    }).catch((err: Error) => ({ data: null, error: { message: err.message } }))
    status = sendStatus(res as { data?: unknown, error?: unknown })
  }
  await logAuditEvent({ category: 'payment', action: 'payout.account_told', targetType: 'organization', targetId: partnerId, status: status === 'success' || status === 'held' ? 'success' : 'failure', details: JSON.stringify({ email: status }) })
}
