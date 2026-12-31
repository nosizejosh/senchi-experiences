/** Reminders to a company on credit (#633, D286): which day each goes, and what it says */
import { describe, expect, it } from 'vitest'
import { companyReminderDue, companyReminderEmail, companyReminderWords } from '../../../layers/booking/shared/utils/companyReminder'
import { REMINDER_RULES } from '../../../layers/booking/shared/utils/reminderRules'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const D = REMINDER_RULES.defaults
const b = { dueOn: '2027-03-20', onCreditOn: '2027-02-01' }
const on = (day: string, rules: Partial<typeof D> = {}, booking = b) => companyReminderDue(booking, day, { ...D, ...rules } as typeof D)

describe('which reminder is due', () => {
  it('from a week before until the day before; and from the day after, up to 3 days late', () => {
    expect(['2027-03-12', '2027-03-13', '2027-03-16', '2027-03-17', '2027-03-20', '2027-03-21', '2027-03-24', '2027-03-25'].map(d => on(d)))
      .toEqual([null, 'before', 'before', 'before', null, 'after', 'after', null])
  })
  it('the first never reaches the due day, however late it may be', () => {
    expect(['2027-03-18', '2027-03-19', '2027-03-20'].map(d => on(d, { companyBeforeDays: 2, companyCatchUpDays: 7 }))).toEqual(['before', 'before', null])
  })
  it('not on the day it went on credit, but the day after', () => {
    const late = { dueOn: '2027-03-20', onCreditOn: '2027-03-14' }
    expect(on('2027-03-14', {}, late)).toBeNull()
    expect(on('2027-03-15', {}, late)).toBe('before')
  })
  it('short terms, or a setting raised once its day had passed, still get one before the due day (#633 review)', () => {
    expect(on('2027-03-19', {}, { dueOn: '2027-03-20', onCreditOn: '2027-03-18' })).toBe('before')
    expect(on('2027-03-12', { companyBeforeDays: 14 })).toBe('before')
  })
  it('0 turns each one off', () => {
    expect(on('2027-03-20', { companyBeforeDays: 0 })).toBeNull()
    expect(on('2027-03-13', { companyBeforeDays: 0 })).toBeNull()
    expect(on('2027-03-21', { companyAfterDays: 0 })).toBeNull()
  })
})

describe('what it says', () => {
  const mail = (kind: 'before' | 'after', link: string | null = 'https://x.test/booking/SNCH-1?token=t') => companyReminderEmail({ kind, number: 'INV-2027-0007', company: 'Acme Ghana Ltd', seller: '82Brands', brand: BRAND, code: 'SNCH-ABC234', occasion: 'Team day-out', date: '2027-02-20', leftPesewas: 1_084_050, dueOn: '2027-03-20', link })
  it('before: due on its day, what is left, the pay link', () => {
    const m = mail('before')
    expect(m.subject).toBe('Invoice INV-2027-0007 is due on 20 Mar 2027')
    expect(m.text).toContain('Left to pay: GH₵10,840.50.')
    expect(m.text).toContain('Pay by mobile money or card: https://x.test/booking/SNCH-1?token=t')
  })
  it('after: was due, and thanks for a transfer already sent', () => {
    const m = mail('after', null)
    expect(m.subject).toBe('Invoice INV-2027-0007 was due on 20 Mar 2027')
    expect(m.text).toContain('we don\'t have the full payment yet')
    expect(m.text).toContain('already sent it by bank transfer')
    expect(m.text).not.toContain('Pay by mobile money')
  })
  it('one that never went says so only while it can still go', () => {
    const at = '2027-03-13T08:00:00.000Z'
    expect(companyReminderWords('before', { status: 'failed', at })).toBe('Reminder before the due day refused 2027-03-13; it is tried again.')
    expect(companyReminderWords('before', { status: 'failed', at }, false)).toBe('Reminder before the due day refused 2027-03-13.')
    expect(companyReminderWords('before', { status: 'not_sent', at, why: 'no_billing_email' }, false)).toBeNull()
    expect(companyReminderWords('after', { status: 'sending', at })).toBe('Reminder after the due day started 2027-03-13; it isn\'t clear that it went.')
  })
  it('staff read what became of each', () => {
    const at = '2027-03-13T08:00:00.000Z'
    expect(companyReminderWords('before', { status: 'held', at })).toBe('Reminder before the due day held in the outbox 2027-03-13.')
    expect(companyReminderWords('after', { status: 'sent', at })).toBe('Reminder after the due day emailed 2027-03-13.')
    expect(companyReminderWords('after', { status: 'not_sent', at, why: 'out_of_date' })).toBe('Reminder after the due day not sent: the invoice no longer says the booking\'s total: issue it again.')
  })
})
