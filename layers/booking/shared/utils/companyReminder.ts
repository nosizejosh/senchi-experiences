/**
 * Reminders to a company before and after a booking on credit falls due
 * (#633, D286). Pure: the job, the back office and the tests share these.
 * Days are ISO dates; Ghana is on GMT, so today there is today in UTC.
 */
import type { ReminderRules } from './reminderRules'
import { ghanaDate } from './receipt'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandSignOff } from '../../../themes/shared/utils/siteBrand'

export type CompanyReminderKind = 'before' | 'after'
/** Why one that is due can't go yet: it is tried again while its days last */
export type NotSentWhy = 'no_billing_email' | 'no_invoice' | 'out_of_date' | 'not_configured'
/** What became of one: `sending` is claimed (never sent twice, even after a crash), `failed` is a refused email, `not_sent` waits for someone to put it right */
export interface CompanyReminderState { status: 'sending' | 'sent' | 'held' | 'failed' | 'not_sent', at: string, invoice?: string, why?: NotSentWhy }
export type CompanyReminders = Partial<Record<CompanyReminderKind, CompanyReminderState>>

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

export type CompanyReminderRules = Pick<ReminderRules, 'companyBeforeDays' | 'companyAfterDays' | 'companyCatchUpDays'>

/**
 * Which reminder is due today, or null: from `companyBeforeDays`
 * before the due day until the day before it, so a booking put on credit
 * later than that, or a setting raised meanwhile, still gets one; and from
 * `companyAfterDays` after it, up to `companyCatchUpDays` late in case the
 * job was down or something had to be put right first (0 turns either off).
 * Never on the day the booking went on credit (they have just agreed to it).
 */
export function companyReminderDue(b: { dueOn: string, onCreditOn: string }, today: string, r: CompanyReminderRules): CompanyReminderKind | null {
  if (r.companyBeforeDays > 0) {
    if (today >= addDays(b.dueOn, -r.companyBeforeDays) && today < b.dueOn && today > b.onCreditOn) return 'before'
  }
  if (r.companyAfterDays > 0) {
    const from = addDays(b.dueOn, r.companyAfterDays)
    if (today >= from && today <= addDays(from, r.companyCatchUpDays)) return 'after'
  }
  return null
}

const cedis = (p: number) => `GH₵${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** The email: which invoice, for which day, what is left and when it was due, how to pay. No guest's name or contact (D255) */
export function companyReminderEmail(i: { kind: CompanyReminderKind, number: string, company: string, seller: string, brand: BrandNames, code: string, occasion: string, date: string, leftPesewas: number, dueOn: string, link: string | null, /** The charge of a cancelled booking (#632) */ cancellation?: boolean }) {
  const due = ghanaDate(i.dueOn)
  const text = [
    `Hello ${i.company},`,
    '',
    i.kind === 'before'
      ? `This is a reminder that invoice ${i.number} is due on ${due}.`
      : `Invoice ${i.number} was due on ${due}, and we don't have the full payment yet.`,
    '',
    `It is for ${i.cancellation ? 'the cancellation charge of ' : ''}booking ${i.code}: ${i.occasion} on ${ghanaDate(i.date)}.`,
    `Left to pay: ${cedis(i.leftPesewas)}.`,
    ...(i.link ? ['', `Pay by mobile money or card: ${i.link}`] : []),
    '',
    'If you have already sent it by bank transfer, thank you: there is nothing more to do. We mark it paid once it reaches the account.',
    '',
    'The invoice is attached.',
    '',
    `Sold by ${i.seller}.`,
    '',
    brandSignOff(i.brand)
  ].join('\n')
  return { subject: i.kind === 'before' ? `Invoice ${i.number} is due on ${due}` : `Invoice ${i.number} was due on ${due}`, text }
}

const WHY: Record<NotSentWhy, string> = {
  no_billing_email: 'the company has no billing email',
  no_invoice: 'there is no invoice in force',
  out_of_date: 'the invoice no longer says the booking\'s total: issue it again',
  not_configured: 'email isn\'t set up here'
}
/**
 * One reminder as staff read it on the booking's Company card. `trying`: it
 * is still due, so one that didn't go is tried again; otherwise one that
 * never went has nothing left to say (null).
 */
export function companyReminderWords(kind: CompanyReminderKind, s: CompanyReminderState, trying = true): string | null {
  if (!trying && s.status === 'not_sent') return null
  const what = kind === 'before' ? 'Reminder before the due day' : 'Reminder after the due day'
  const day = s.at.slice(0, 10)
  if (s.status === 'not_sent') return `${what} not sent: ${s.why ? WHY[s.why] : 'something is missing'}.`
  if (s.status === 'failed') return `${what} refused ${day}${trying ? '; it is tried again' : ''}.`
  // Claimed, with no clear answer from the email service: never sent again, so staff can ask or send the invoice themselves
  if (s.status === 'sending') return `${what} started ${day}; it isn't clear that it went.`
  return `${what} ${s.status === 'held' ? 'held in the outbox' : 'emailed'} ${day}.`
}
