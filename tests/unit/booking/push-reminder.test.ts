import { describe, expect, it } from 'vitest'
import { reminderText, remindersDue, type ReminderBooking } from '../../../layers/booking/shared/utils/pushReminder'

const b = (over: Partial<ReminderBooking> = {}): ReminderBooking => ({
  code: 'SNCH-7KQ2MD', status: 'confirmed', onDate: '2027-03-12', balanceDueDate: '2027-03-05', totalPesewas: 115800, netPesewas: 34740, themeName: 'Lake day-out', ...over
})

describe('which push reminders are due (#246, D149)', () => {
  it('the trip: two days before and the day before, not three days before or on the day', () => {
    expect(remindersDue(b({ balanceDueDate: null }), '2027-03-09')).toEqual([])
    expect(remindersDue(b({ balanceDueDate: null }), '2027-03-10')).toEqual([{ kind: 'trip', dueOn: '2027-03-12' }])
    expect(remindersDue(b({ balanceDueDate: null }), '2027-03-11')).toEqual([{ kind: 'trip', dueOn: '2027-03-12' }])
    expect(remindersDue(b({ balanceDueDate: null }), '2027-03-12')).toEqual([])
  })

  it('only a booked trip: not asked, quoted, held, ended or done', () => {
    for (const status of ['requested', 'quoted', 'awaiting_payment', 'cancelled', 'refunded', 'expired', 'completed']) {
      expect(remindersDue(b({ status, balanceDueDate: null }), '2027-03-11')).toEqual([])
    }
    for (const status of ['awaiting_partner', 'confirmed', 'balance_due', 'paid']) {
      expect(remindersDue(b({ status, balanceDueDate: null }), '2027-03-11')).toHaveLength(1)
    }
  })

  it('the balance: from two days before its date to the date, only with money left on a confirmed booking', () => {
    expect(remindersDue(b(), '2027-03-02')).toEqual([])
    expect(remindersDue(b(), '2027-03-03')).toEqual([{ kind: 'balance', dueOn: '2027-03-05' }])
    expect(remindersDue(b(), '2027-03-05')).toEqual([{ kind: 'balance', dueOn: '2027-03-05' }])
    expect(remindersDue(b(), '2027-03-06')).toEqual([])
    expect(remindersDue(b({ netPesewas: 115800 }), '2027-03-04')).toEqual([])
    expect(remindersDue(b({ status: 'paid' }), '2027-03-04')).toEqual([])
    expect(remindersDue(b({ status: 'balance_due' }), '2027-03-04')).toEqual([{ kind: 'balance', dueOn: '2027-03-05' }])
  })

  it('both on one day when the dates are close', () => {
    expect(remindersDue(b({ onDate: '2027-03-06' }), '2027-03-04')).toEqual([{ kind: 'trip', dueOn: '2027-03-06' }, { kind: 'balance', dueOn: '2027-03-05' }])
  })
})

describe('what a push reminder says', () => {
  const link = '/booking/SNCH-7KQ2MD?token=t'
  it('the trip, two days ahead and tomorrow, with the booking link and no guest details', () => {
    expect(reminderText('trip', b(), '2027-03-10', link)).toEqual({ title: 'Lake day-out is on Fri 12 Mar 2027', body: 'Your day\'s plan, meeting time and directions are on your booking, SNCH-7KQ2MD.', url: link, tag: 'trip-SNCH-7KQ2MD' })
    expect(reminderText('trip', b(), '2027-03-11', link).title).toBe('Lake day-out is tomorrow')
  })
  it('the balance: what is left, and by when or today', () => {
    expect(reminderText('balance', b(), '2027-03-03', link)).toEqual({ title: 'GH₵810.60 left to pay by Fri 5 Mar 2027', body: 'Pay the rest for SNCH-7KQ2MD to keep your booking.', url: link, tag: 'balance-SNCH-7KQ2MD' })
    expect(reminderText('balance', b(), '2027-03-05', link).title).toBe('GH₵810.60 left to pay today')
  })
})

describe('System → Reminders sets how far ahead (#660, D274)', () => {
  it('a day ahead sends only the day before; a week ahead from seven days before', () => {
    expect(remindersDue(b({ balanceDueDate: null }), '2027-03-10', 1)).toEqual([])
    expect(remindersDue(b({ balanceDueDate: null }), '2027-03-11', 1)).toEqual([{ kind: 'trip', dueOn: '2027-03-12' }])
    expect(remindersDue(b({ balanceDueDate: null }), '2027-03-05', 7)).toEqual([{ kind: 'trip', dueOn: '2027-03-12' }])
    expect(remindersDue(b({ balanceDueDate: null }), '2027-03-04', 7)).toEqual([])
  })
})
