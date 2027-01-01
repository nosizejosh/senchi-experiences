import { and, eq, sql } from 'drizzle-orm'
import { booking, payment, paymentRefund, ruleRun, type approval } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { z } from '../../../shared/app/utils/zod'
import { carMoneyRefused } from '../../../tripdays/server/utils/rideCarRead'
import { prepareRefund, sendRefund, type PreparedRefund } from '../../../booking/server/utils/refundPayment'
import { BookingError } from '../../../booking/server/utils/submitBooking'
import { NEVER_OWNED, paymentNet } from '../../../booking/shared/utils/payments'
import { MIN_REFUND_PESEWAS, REFUND_RULES, sentPesewas, type RefundFor } from '../../../booking/shared/utils/refundRules'
import { contentKind } from '../../../memories/server/utils/contentQueueApproval'
import { reviewReplyKind } from '../../../booking/server/utils/reviewReplyApproval'
import { salesDraftKind } from '../../../pipeline/server/utils/salesDeskApproval'
import { RefundUnclear } from '../../../payments/server/utils/paystack'
import { ACTIONS, nameOf } from '../playbooks/actions'
import { ACTION_KEYS, playbook, type ActionKey, type Door } from '../playbooks/registry'
import { approveRunFor } from '../playbooks/run'
import { inOrder } from './seal'

/**
 * What can be approved (#1090, D451): this list and nothing else, whoever
 * asks. Each says from the server's own records what a yes does, now, and
 * does it through the other layers' functions.
 *
 * - `look` changes nothing. What it returns as `now` is sealed with the words,
 *   so a yes to something that has changed since is refused.
 * - `hold` runs in the yes's own transaction, for a kind that must reserve
 *   something under a lock before it acts. Anything that isn't as it was sealed
 *   throws `ChangedSince`, and the yes is given back.
 * - `act` is called once, by the approval that claimed it, and never again.
 * - `outcome` reads what came of one whose answer was lost, and does nothing.
 * - `edit` takes the few fields an approver may change, and only makes money
 *   less: more is a new request.
 * - `beside` is read each time the inbox is shown, and is neither kept nor
 *   sealed: where one leads, and how many messages of it can be copied (#1271).
 * - `copy` gives an approved one's words as they go out, for the person who
 *   sends them by hand. Names are put in here and nowhere before.
 */
export type Approval = typeof approval.$inferSelect
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
export class ChangedSince extends Error {}
export interface Held { refundId?: string, prepared: unknown }
export interface Looked { title: string, will: string, now: unknown, /** Why it can't be done as it is, though it can be changed */ cant?: string, /** The rule's reasons, as they are now */ why?: string[], /** Nothing is left to approve, and why */ nothing?: string }
/** What an approver may change. `words` are kept as a list of messages, one box each (#1271, D491) */
export type KindField = { key: string, label: string, unit: 'pesewas', help: string } | { key: string, label: string, unit: 'words', help: string, /** Letters in each, at most */ max: number }
export interface Beside { link?: { label: string, to: string }, /** Its messages, once they can be copied: when each was sent, or null while it wasn't */ copies?: Array<string | null>, /** What became of it since, said in place of its result */ note?: string, /** What somebody else wrote that it is about, read as the inbox is shown and never kept with it */ said?: Array<{ about: string, words: string }>, /** When its rule says it should be done by */ due?: string }
export interface Kind {
  label: string
  door: Door | null
  /** Its door in words of its own, where the door's would be wrong: a guest isn't someone new */
  doorSays?: string
  /** What the team's email says in place of `will`, for a kind whose words may say what a guest wrote: an email can't be taken back when they ask to be forgotten (#1361) */
  mail?: string
  /** The fields an approver may change, for the page */
  fields?: KindField[]
  /** Where a yes is said when the inbox can't show what it is to: it then offers none, and says this */
  there?: string
  look: (input: Record<string, unknown>) => Promise<Looked>
  edit?: (input: Record<string, unknown>, change: unknown) => Record<string, unknown>
  hold?: (tx: Tx, a: Approval, by: string) => Promise<Held>
  act: (a: Approval, by: string, held: Held | null) => Promise<{ status: 'approved' | 'failed' | 'unsure', result: string }>
  outcome?: (a: Approval) => Promise<{ status: 'approved' | 'failed', result: string } | null>
  /** Somebody said no to one: for a kind with a clock of its own. It never fails the no */
  declined?: (a: Approval) => Promise<void>
  /** By approval id, for all of its kind at once */
  beside?: (list: Approval[]) => Promise<Map<string, Beside>>
  copy?: (a: Approval, by: string) => Promise<string[] | { cant: string }>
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
    return { title: r.title, will: r.will, now: { subject: run.subject, on: r.stands ?? null, crossed: run.crossed.map(c => [c.measure, c.part, c.value, c.limit]) }, why: run.crossed.map(c => c.says), nothing: r.nothing }
  },
  act: (a, by) => approveRunFor(String(a.input.run), by, a.id)
})

const refundInput = z.object({ reference: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._=-]+$/), amountPesewas: z.number().int().min(MIN_REFUND_PESEWAS) })
const FOR = { goodwill: 'as goodwill', cheaper_day: 'for a cheaper day', weather: 'for the weather change Paystack refused it for before', never_owed: 'as money paid late or twice' }
/**
 * The refund as it would go, reserved by the booking layer's own function
 * under its own locks (the booking, then the payment, as everywhere), and read
 * back: what it counts as is that function's to say, never worked out here
 */
async function reserve(tx: Tx, input: Record<string, unknown>, madeFor: RefundFor, by?: string) {
  const { reference, amountPesewas } = refundInput.parse(input)
  await tx.execute(sql`select b.id from booking b join payment p on p.booking_id = b.id where p.reference = ${reference} for update of b`)
  await tx.execute(sql`select id from payment where reference = ${reference} for update`)
  const [f] = await tx.select({ p: payment, code: booking.code, status: booking.status, onCreditAt: booking.onCreditAt }).from(payment).innerJoin(booking, eq(booking.id, payment.bookingId)).where(eq(payment.reference, reference)).limit(1)
  if (!f) throw no(404, 'No payment of a booking has that reference.')
  const left = paymentNet(f.p, await tx.select().from(paymentRefund).where(eq(paymentRefund.paymentId, f.p.id))).refundable
  const now = { payment: f.p.id, paid: f.p.status, left, booking: f.status, madeFor }
  if (f.p.status !== 'success' || amountPesewas > left) return { ...f, left, now, prepared: null, as: null }
  let prepared: PreparedRefund
  try { prepared = await prepareRefund(tx, f.p.id, { amountPesewas, reason: 'admin', userId: by, byHand: true, madeFor }) }
  catch (e) { throw e instanceof BookingError ? no(409, e.message.slice(0, 300)) : e }
  const [row] = await tx.select().from(paymentRefund).where(eq(paymentRefund.id, prepared.refundId)).limit(1)
  const as: keyof typeof FOR = row!.priceOffPesewas != null ? 'cheaper_day' : row!.weatherChangeId ? 'weather' : NEVER_OWNED.has(row!.reason) ? 'never_owed' : 'goodwill'
  return { ...f, left, now: { ...now, as, sends: prepared.amount, onCredit: !!f.onCreditAt }, prepared, as }
}
/** Thrown to give back what was only reserved to be looked at */
class LookedAt { constructor(readonly was: Awaited<ReturnType<typeof reserve>>) {} }

/** Money back on a booking's payment, beyond what the terms give: asked by one person, approved by another */
const refund: Kind = {
  label: 'Refund part of a payment',
  door: 'money',
  fields: [{ key: 'amountPesewas', label: 'Amount', unit: 'pesewas', help: 'You can make it less. More is a new request.' }],
  async look(input) {
    const { reference, amountPesewas } = refundInput.parse(input)
    const { byHand } = await rulesNow(REFUND_RULES)
    const r = await getAdminDB().transaction(async (tx) => { throw new LookedAt(await reserve(tx, input, byHand)) }).catch((e: unknown) => {
      if (e instanceof LookedAt) return e.was
      throw e
    })
    const title = `Refund ${cedis(amountPesewas)} on ${r.code}`
    if (r.p.status !== 'success') return { title, will: '', now: null, nothing: `Payment ${reference} is ${r.p.status}, so there is nothing to refund.` }
    if (!r.prepared) {
      if (r.left < MIN_REFUND_PESEWAS) {
        // Spoken for isn't gone: Paystack can still refuse a refund on its way, and a payment held for one is let go again (#1276). It waits
        const spoken = !!r.p.refundHeldAt || await getAdminDB().$count(paymentRefund, and(eq(paymentRefund.paymentId, r.p.id), eq(paymentRefund.status, 'pending'))) > 0
        if (!spoken) return { title, will: '', now: null, nothing: r.left ? `Only ${cedis(r.left)} is left on this payment, less than Paystack sends.` : 'Nothing is left on this payment.' }
        const cant = 'Nothing can go back on this payment just now: a refund of it is still on its way, or it is held for one.'
        return { title, will: `${cant} Decline this, or wait.`, now: { ...r.now, short: true }, cant }
      }
      const cant = `Only ${cedis(r.left)} is left on this payment, so ${cedis(amountPesewas)} can't go back.`
      return { title, will: `${cant} Make it less, or decline it.`, now: { ...r.now, short: true }, cant }
    }
    const after = r.left - r.prepared.amount
    return {
      title,
      will: `${cedis(r.prepared.amount)} of the ${cedis(r.p.amountPesewas)} paid with ${reference} goes back ${r.p.method === 'gift_card' ? 'onto the gift card' : 'to whoever paid it, through Paystack'}, ${FOR[r.as]}. ${after ? `${cedis(after)} is` : 'Nothing is'} left on the payment after it.${r.onCreditAt && r.as !== 'never_owed' ? ' The booking is on a company\'s credit, so it is owed again.' : ''} It can't be taken back.`,
      now: r.now
    }
  },
  edit(input, change) {
    const was = refundInput.parse(input)
    const next = refundInput.pick({ amountPesewas: true }).safeParse(change)
    if (!next.success) throw no(400, `Give an amount of ${cedis(MIN_REFUND_PESEWAS)} or more: Paystack sends nothing less.`)
    if (next.data.amountPesewas > was.amountPesewas) throw no(422, `It can be made less than ${cedis(was.amountPesewas)}, not more. More is a new request.`)
    return { ...was, amountPesewas: next.data.amountPesewas }
  },
  // Under the payment's lock until the refund's row is there, so nothing can move between what was shown and what is reserved
  async hold(tx, a, by) {
    const r = await reserve(tx, a.input, (a.now as { madeFor: RefundFor }).madeFor, by)
    if (!r.prepared || inOrder(r.now) !== inOrder(a.now)) throw new ChangedSince()
    return { refundId: r.prepared.refundId, prepared: r.prepared }
  },
  async act(_a, by, held) {
    const refundId = held!.refundId!
    try { await sendRefund(held!.prepared as PreparedRefund, { reason: 'admin', userId: by }) }
    catch (e) {
      if (e instanceof RefundUnclear) return { status: 'unsure', result: UNSURE }
      const out = await outcomeOf(refundId)
      // Failed only when the refund itself says so. Anything else may have gone, or will be asked about by the payment sweep
      return out?.status === 'failed' ? { status: 'failed', result: e instanceof BookingError ? e.message.slice(0, 300) : out.result } : { status: 'unsure', result: UNSURE }
    }
    return await outcomeOf(refundId) ?? { status: 'unsure', result: UNSURE }
  },
  outcome: a => a.refundId ? outcomeOf(a.refundId) : Promise.resolve(null),
  // Promised to a guest who said yes to a smaller car (#1123): a no there is the team's to put right
  declined: a => carMoneyRefused(a.id, Number(a.input.amountPesewas))
}
const UNSURE = 'There was no clear answer, so it may have gone. Don\'t ask for it again: the payment checks look for it, and this says what they find. Until then, see System → Payments, card 8.'
/** What came of the refund an approval reserved, from its own row; null while nobody knows */
async function outcomeOf(refundId: string): Promise<{ status: 'approved' | 'failed', result: string } | null> {
  const [r] = await getAdminDB().select().from(paymentRefund).where(eq(paymentRefund.id, refundId)).limit(1)
  if (!r) return null
  if (r.status === 'failed') return { status: 'failed', result: 'Paystack refused it. Look in System → Payments.' }
  const amount = cedis(sentPesewas(r))
  return r.status === 'processed' ? { status: 'approved', result: `${amount} went back.` } : r.paystackRefundId ? { status: 'approved', result: `${amount} is on its way back.` } : null
}

export const KIND_KEYS = [...ACTION_KEYS, 'refund', 'sales_draft', 'content', 'review_reply'] as const
export type KindKey = typeof KIND_KEYS[number]
export const KINDS: Record<KindKey, Kind> = { ...Object.fromEntries(ACTION_KEYS.map(k => [k, ofRun(k)])) as Record<ActionKey, Kind>, refund, sales_draft: salesDraftKind, content: contentKind, review_reply: reviewReplyKind }
export const kindOf = (key: string): Kind => {
  const k = Object.hasOwn(KINDS, key) ? KINDS[key as KindKey] : undefined
  if (!k) throw no(409, 'The app can\'t do this any more.')
  return k
}
/** What a person may ask for from the page: the playbooks ask for theirs themselves */
export const ASKED_BY_PEOPLE: Partial<Record<KindKey, typeof refundInput>> = { refund: refundInput }
