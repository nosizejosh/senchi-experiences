import { eq } from 'drizzle-orm'
import { booking, payment, paymentRefund, ruleRun, type approval } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { z } from '../../../shared/app/utils/zod'
import { refundPayment } from '../../../booking/server/utils/refundPayment'
import { BookingError } from '../../../booking/server/utils/submitBooking'
import { paymentNet } from '../../../booking/shared/utils/payments'
import { MIN_REFUND_PESEWAS, REFUND_RULES, type RefundFor } from '../../../booking/shared/utils/refundRules'
import { RefundUnclear } from '../../../payments/server/utils/paystack'
import { ACTIONS, nameOf } from '../playbooks/actions'
import { ACTION_KEYS, playbook, type ActionKey, type Door } from '../playbooks/registry'
import { approveRunFor } from '../playbooks/run'

/**
 * What can be approved (#1090, D451): this list and nothing else, whoever
 * asks. Each says from the server's own records what a yes does, now, and
 * does it through the other layers' functions.
 *
 * - `look` changes nothing. What it returns as `now` is sealed with the words,
 *   so a yes to something that has changed since is refused.
 * - `act` is called once, by the approval that claimed it, and never again:
 *   money whose answer was lost is looked for by a person, not sent twice.
 * - `edit` takes the few fields an approver may change, and only makes money
 *   less: more is a new request.
 */
export type Approval = typeof approval.$inferSelect
export interface Looked { title: string, will: string, now: unknown, /** The rule's reasons, as they are now */ why?: string[], /** Nothing is left to approve, and why */ nothing?: string }
export interface Kind {
  label: string
  door: Door | null
  /** The fields an approver may change, for the page */
  fields?: Array<{ key: string, label: string, unit: 'pesewas', help: string }>
  look: (input: Record<string, unknown>) => Promise<Looked>
  edit?: (input: Record<string, unknown>, change: unknown) => Record<string, unknown>
  act: (a: Approval, by: string) => Promise<{ status: 'approved' | 'failed' | 'unsure', result: string }>
}
const cedis = (pesewas: number) => `GH₵${(pesewas / 100).toLocaleString('en-GB', { minimumFractionDigits: pesewas % 100 ? 2 : 0 })}`
const no = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

/** A playbook's action waiting at level 3: the run keeps what it is about */
const ofRun = (key: ActionKey): Kind => ({
  label: ACTIONS[key].label,
  door: ACTIONS[key].door,
  async look(input) {
    const [run] = await getAdminDB().select().from(ruleRun).where(eq(ruleRun.id, String(input.run))).limit(1)
    const p = playbook(run?.playbook)
    if (!run || !p) return { title: '', will: '', now: null, nothing: 'The app doesn\'t do this any more.' }
    if (run.status !== 'waiting') return { title: run.title, will: run.will, now: null, nothing: run.result ?? 'The rule doesn\'t ask for it any more.' }
    const r = await ACTIONS[key].ready(run.subject, p, await nameOf(run.subject))
    return { title: r.title, will: r.will, now: { subject: run.subject, crossed: run.crossed.map(c => [c.measure, c.part, c.value, c.limit]) }, why: run.crossed.map(c => c.says), nothing: r.nothing }
  },
  act: (a, by) => approveRunFor(String(a.input.run), by, a.id)
})

const refundInput = z.object({ reference: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._=-]+$/), amountPesewas: z.number().int().min(MIN_REFUND_PESEWAS) })
async function paymentOf(reference: string) {
  const db = getAdminDB()
  const [r] = await db.select({ p: payment, code: booking.code, status: booking.status }).from(payment).innerJoin(booking, eq(booking.id, payment.bookingId)).where(eq(payment.reference, reference)).limit(1)
  if (!r) throw no(404, 'No payment of a booking has that reference.')
  return { ...r, left: paymentNet(r.p, await db.select().from(paymentRefund).where(eq(paymentRefund.paymentId, r.p.id))).refundable }
}

/** Money back on a booking's payment, beyond what the terms give: asked by one person, approved by another */
const refund: Kind = {
  label: 'Refund part of a payment',
  door: 'money',
  fields: [{ key: 'amountPesewas', label: 'Amount', unit: 'pesewas', help: 'You can make it less. More is a new request.' }],
  async look(input) {
    const { reference, amountPesewas } = refundInput.parse(input)
    const { p, code, status, left } = await paymentOf(reference)
    const title = `Refund ${cedis(amountPesewas)} on ${code}`
    if (p.status !== 'success') return { title, will: '', now: null, nothing: `Payment ${reference} is ${p.status}, so there is nothing to refund.` }
    if (amountPesewas > left) return { title, will: '', now: null, nothing: left ? `Only ${cedis(left)} is left on this payment.` : 'Nothing is left on this payment.' }
    const { byHand } = await rulesNow(REFUND_RULES)
    return {
      title,
      will: `${cedis(amountPesewas)} of the ${cedis(p.amountPesewas)} paid with ${reference} goes back ${p.method === 'gift_card' ? 'onto the gift card' : 'to whoever paid it, through Paystack'}, as ${byHand === 'cheaper_day' ? 'a cheaper day' : 'a goodwill'}. ${left === amountPesewas ? 'Nothing is' : `${cedis(left - amountPesewas)} is`} left on the payment after it. It can't be taken back.`,
      now: { payment: p.id, left, booking: status, madeFor: byHand }
    }
  },
  edit(input, change) {
    const was = refundInput.parse(input)
    const next = refundInput.pick({ amountPesewas: true }).safeParse(change)
    if (!next.success) throw no(400, `Give an amount of ${cedis(MIN_REFUND_PESEWAS)} or more: Paystack sends nothing less.`)
    if (next.data.amountPesewas > was.amountPesewas) throw no(422, `It can be made less than ${cedis(was.amountPesewas)}, not more. More is a new request.`)
    return { ...was, amountPesewas: next.data.amountPesewas }
  },
  async act(a, by) {
    const { reference, amountPesewas } = refundInput.parse(a.input)
    // What it was shown to be for, not what the setting says by now
    const { madeFor } = a.now as { madeFor: RefundFor }
    const { p } = await paymentOf(reference)
    try {
      const r = await refundPayment(p.id, { amountPesewas, reason: 'admin', userId: by, byHand: true, madeFor })
      return { status: 'approved', result: r.status === 'processed' ? `${cedis(r.amountPesewas)} went back.` : `${cedis(r.amountPesewas)} is on its way back.` }
    }
    catch (e) {
      // It may have gone: never sent again from here (D318)
      if (e instanceof RefundUnclear) return { status: 'unsure', result: 'Paystack didn\'t answer clearly, so it may have gone. It is in System → Payments, card 8: look for it in Paystack and don\'t ask for it again.' }
      return { status: 'failed', result: e instanceof BookingError ? e.message.slice(0, 300) : 'Paystack refused it. Look in System → Payments.' }
    }
  }
}

export const KIND_KEYS = [...ACTION_KEYS, 'refund'] as const
export type KindKey = typeof KIND_KEYS[number]
export const KINDS: Record<KindKey, Kind> = { ...Object.fromEntries(ACTION_KEYS.map(k => [k, ofRun(k)])) as Record<ActionKey, Kind>, refund }
export const kindOf = (key: string): Kind => {
  const k = Object.hasOwn(KINDS, key) ? KINDS[key as KindKey] : undefined
  if (!k) throw no(409, 'The app can\'t do this any more.')
  return k
}
/** What a person may ask for from the page: the playbooks ask for theirs themselves */
export const ASKED_BY_PEOPLE: Partial<Record<KindKey, typeof refundInput>> = { refund: refundInput }
