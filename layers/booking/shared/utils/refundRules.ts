/**
 * Refunds as settings: what a refund made by hand is for (#1062, D395), below,
 * and one smaller than Paystack will send (#981, D390). Paystack refuses any
 * refund under GH₵1 ("Cannot refund less than GHS1"), so one that works out
 * smaller is rounded up to GH₵1, or left for a person: System → Bookings.
 * What was added is kept beside the amount owed (`payment_refund.
 * rounded_up_pesewas`), so nobody is ever asked to pay it back. Money going
 * back onto a gift card never goes through Paystack and is never rounded.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

/** The least Paystack refunds, in pesewas: its own limit, not ours to change */
export const MIN_REFUND_PESEWAS = 100

export interface RefundRules {
  [k: string]: number | string
  /** A refund that works out under GH₵1: rounded up so it can go, or left for a person to pay */
  small: 'round_up' | 'by_hand'
  /** A refund a sys-admin makes by hand (#1062, D395): what the form starts on, and what one sent without saying is */
  byHand: RefundFor
}

/** A goodwill is never asked for again; one for a cheaper day comes off the price as the booking moves to it */
export type RefundFor = 'goodwill' | 'cheaper_day'
export const REFUND_FOR: { value: RefundFor, label: string }[] = [
  { value: 'goodwill', label: 'A goodwill: never asked for again' },
  { value: 'cheaper_day', label: 'For a cheaper day: it comes off the price when the booking moves to one' }
]

export const REFUND_DEFAULTS: RefundRules = { small: 'round_up', byHand: 'goodwill' }

export const REFUND_RULES: RuleGroup<RefundRules> = {
  key: 'refunds',
  title: 'Refunds',
  intro: 'What a refund made by hand in System → Payments is for, and what happens when one works out under GH₵1, which Paystack never sends: after a cancellation or a cheaper weather change, for example.',
  fields: [
    { key: 'byHand', kind: 'choice', label: 'A refund made by hand starts as', help: 'Whoever makes it can change it. It matters if the trip later costs more: a goodwill is still never asked for again, and what came off for a cheaper day is. On a company\'s credit every refund is owed again either way.', options: REFUND_FOR },
    { key: 'small', kind: 'choice', label: 'A refund under GH₵1', help: 'Rounding up costs 82Brands less than GH₵1 each time, and nobody is asked for it back. Either way, when less than GH₵1 of the payment is left, it is listed in System → Payments, card 8, to pay by mobile money.', options: [{ value: 'round_up', label: 'Rounded up to GH₵1, and it goes by itself' }, { value: 'by_hand', label: 'Listed for a person to pay by mobile money' }] }
  ],
  defaults: REFUND_DEFAULTS,
  appliesTo: 'Refunds that start from now on follow it.'
}

/** What is added to a refund so Paystack takes it: 0 when it is big enough, when the rule says a person pays it, or when the payment hasn't GH₵1 left */
export function roundedUp(owedPesewas: number, leftPesewas: number, small: RefundRules['small']): number {
  return small === 'round_up' && owedPesewas > 0 && owedPesewas < MIN_REFUND_PESEWAS && leftPesewas >= MIN_REFUND_PESEWAS ? MIN_REFUND_PESEWAS - owedPesewas : 0
}

/** What went, or goes, to the payer: what was owed and what was added so Paystack would take it */
export const sentPesewas = (r: { amountPesewas: number, roundedUpPesewas?: number | null }) => r.amountPesewas + (r.roundedUpPesewas ?? 0)

/** A refund Paystack was never asked for, as it is too small: a person's to pay, so nothing starts another */
export const neverGoes = (r: { amountPesewas: number, roundedUpPesewas?: number | null }) => sentPesewas(r) < MIN_REFUND_PESEWAS

/** Said to staff when a refund is under Paystack's least and can't be rounded up. Short: card 8 cuts what Paystack said at 150 letters */
export const TOO_SMALL = 'Paystack sends nothing under GH₵1, so trying again won\'t work. Pay the guest by mobile money, then mark this resolved.'
