import { cedis } from './receipt'
import { TOO_SMALL } from './refundRules'
/**
 * The message Josh gets when money needs attention (#313, D83). Pure and
 * unit-tested (tests/unit/booking/attention.test.ts). Booking code,
 * reference and amount only: never a guest's name, phone or email.
 */

const TITLES: Record<string, string> = {
  payment_refunded: 'A payment was refunded automatically',
  payment_mismatch: 'A payment didn\'t match its booking',
  notice_mismatch: 'A Paystack notice disagreed with Paystack',
  notice_failed: 'A Paystack notice couldn\'t be processed',
  partner_declined: 'A partner said no: booking cancelled and refunded',
  partner_timeout: 'A partner didn\'t answer in time: booking cancelled and refunded',
  refund_not_started: 'A refund didn\'t start',
  refund_failed: 'Paystack couldn\'t complete a refund',
  reconciliation_problem: 'The daily check with Paystack found a problem',
  reconciliation_failed: 'The daily check with Paystack didn\'t run',
  payout_problem: 'A payout needs a look'
}

/** What to do next, per kind */
const NEXT: Record<string, string> = {
  payment_refunded: 'Nothing, unless the guest asks: the refund is on its way. Tell the guest if they haven\'t heard.',
  payment_mismatch: 'Check the payment in Paystack and the booking; refund or charge the difference by hand.',
  notice_mismatch: 'Check the transaction in Paystack; the booking was not changed.',
  notice_failed: 'Open System → Payments, card 5, for the reason; the daily check will apply it if Paystack says paid.',
  partner_declined: 'Tell the guest, and offer another date or partner if you can.',
  partner_timeout: 'Tell the guest, and ask the partner why they didn\'t answer.',
  refund_not_started: 'Refund the payment from System → Payments, card 3.',
  refund_failed: 'Check the refund in Paystack and retry it from System → Payments, card 3.',
  reconciliation_problem: 'Open System → Payments, card 7, for the details.',
  reconciliation_failed: 'Run the day again from System → Payments, card 7.',
  payout_problem: 'Open Back office → Payouts, or System → Scouts\' pay for a scout\'s, and check the transfer in Paystack before paying anything again.'
}

/**
 * A refund Paystack may or may not have sent (#66, #752, D318): raised as
 * `refund_not_started` or `refund_failed`, whose next step is to refund the
 * payment, which could pay twice. Known by the start of its key.
 */
const UNCLEAR = /^(refund_unsent|in_stay_unclear|console_refund_unclear|gift_refund_unclear|refund_failed_unclear):/
const UNCLEAR_WORDS = {
  title: 'A refund may or may not have gone',
  next: 'Look for the refund in Paystack, by the payment\'s reference. If it\'s there, nothing more goes out. If it isn\'t, refund it in Paystack, not from the site.'
}

/** Paystack's news of a refund that could be about more than one of ours (#777, D341): raised as `notice_mismatch`, known by its key */
const UNMATCHED = /^refund_unmatched:/
const UNMATCHED_WORDS = {
  title: 'Paystack\'s news of a refund could be about more than one',
  next: 'Look for this payment\'s refunds in Paystack and see how each one stands. Don\'t send it again from the site.'
}

/** Money that goes back onto a gift card, not to Paystack (#792, D343): the sweeps try again by themselves */
const CARD_RETURN = /^gift_return:/
const CARD_RETURN_WORDS = {
  title: 'A refund onto a gift card didn\'t go through',
  next: 'Nothing yet: the site tries again every few minutes. If it\'s still open tomorrow, open the card in System → Gift cards and codes.'
}

/** What a partner or the host's staff had to know, refused for a day, or for an hour with the stop too close (#949, D398): raised as `notice_failed`, known by its key */
const UNTOLD = /^untold:/
const UNTOLD_WORDS = {
  title: 'A message that matters hasn\'t gone',
  next: 'Tell them yourself, as it says above. Then see why email is refused: Resend\'s log has the reason.'
}

/** A public hunt that had too few players or was called off, and a booking the site couldn't settle by itself (#1114, D517): known by its key */
const HUNT_TICKET = /^hunt_ticket(?:_late)?:/
const HUNT_TICKET_WORDS = {
  title: 'A hunt\'s ticket needs a person',
  next: 'Open the booking in the back office and do what it says above: change its day, cancel it with a full refund, or refund the hunt\'s part by hand. Tell the guest.'
}

/** Under GH₵1, which Paystack never sends (#981, D390): raised by whatever owed it, known by its words */
const SMALL_WORDS = {
  title: 'A refund is too small for Paystack',
  next: 'Pay the guest by mobile money. Card 3 can\'t send it either.'
}

export function attentionMessage(a: { kind: string, dedupeKey?: string | null, bookingCode: string | null, reference: string | null, amountPesewas: number | null, detail: string }, link: string) {
  const unclear = a.detail.includes(TOO_SMALL) ? SMALL_WORDS : UNCLEAR.test(a.dedupeKey ?? '') ? UNCLEAR_WORDS : UNMATCHED.test(a.dedupeKey ?? '') ? UNMATCHED_WORDS : CARD_RETURN.test(a.dedupeKey ?? '') ? CARD_RETURN_WORDS : UNTOLD.test(a.dedupeKey ?? '') ? UNTOLD_WORDS : HUNT_TICKET.test(a.dedupeKey ?? '') ? HUNT_TICKET_WORDS : null
  const title = unclear?.title ?? TITLES[a.kind] ?? 'Money needs attention'
  const what = [a.bookingCode, a.reference && a.reference !== a.bookingCode ? a.reference : null, a.amountPesewas != null ? cedis(a.amountPesewas) : null].filter(Boolean).join(' · ')
  return {
    title,
    what: what ? `${what.replaceAll(' · ', ', ')}.` : '',
    subject: `${title}${a.bookingCode ? ` (${a.bookingCode})` : ''}`,
    text: [
      title + '.',
      what ? `\n${what}` : '',
      `\n${a.detail}`,
      `\nNext: ${unclear?.next ?? NEXT[a.kind] ?? 'Open System → Payments.'}`,
      `\n${link}`,
      '\nMark it resolved in System → Payments, card 8, once it\'s handled.'
    ].join('\n')
  }
}
