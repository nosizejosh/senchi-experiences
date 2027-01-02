import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PARTNER_REASONS, answerBy, askNotice, isPartnerReason, partnerTripState, toPartnerPesewas, unitsText } from '../../../layers/booking/shared/utils/partnerPortal'
import { shortDay } from '../../../layers/booking/shared/utils/shortDay'
import { gsmText } from '../../../server/utils/sms'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const line = (status: string, declineReason: string | null = null, asked = true) => ({ status, asked, declineReason })
const bk = (status: string, cancelReason: string | null = null) => ({ status, cancelReason })

describe('what a partner sees of a stop (#64, D169)', () => {
  it('shows nothing before the guest has paid, or for a hold that ran out', () => {
    for (const s of ['requested', 'quoted', 'awaiting_payment', 'expired']) expect(partnerTripState(line('requested'), bk(s))).toBeNull()
  })
  it('asks on a paid booking waiting for its partners', () => {
    expect(partnerTripState(line('requested'), bk('awaiting_partner'))).toBe('to_answer')
    expect(partnerTripState(line('accepted'), bk('awaiting_partner'))).toBe('said_yes')
    expect(partnerTripState(line('held'), bk('awaiting_partner'))).toBe('booked')
  })
  it('a standing booking is booked, or said yes', () => {
    for (const s of ['confirmed', 'balance_due', 'paid', 'completed']) {
      expect(partnerTripState(line('held'), bk(s))).toBe('booked')
      expect(partnerTripState(line('accepted'), bk(s))).toBe('said_yes')
    }
  })
  it('a stop nobody asked about is booked, never a yes (an instant stop is accepted once paid)', () => {
    expect(partnerTripState(line('accepted', null, false), bk('paid'))).toBe('booked')
    expect(partnerTripState(line('accepted', null, false), bk('awaiting_partner'))).toBe('booked')
  })
  it('names why a cancelled stop ended', () => {
    expect(partnerTripState(line('declined', 'partner'), bk('cancelled', 'partner_declined'))).toBe('said_no')
    expect(partnerTripState(line('declined', 'timeout'), bk('refunded', 'partner_timeout'))).toBe('timed_out')
    expect(partnerTripState(line('cancelled'), bk('cancelled', 'partner_declined'))).toBe('cancelled')
    expect(partnerTripState(line('cancelled'), bk('cancelled', 'guest'))).toBe('guest_cancelled')
    expect(partnerTripState(line('cancelled'), bk('cancelled', null))).toBeNull()
  })
})

describe('what the partner is paid', () => {
  it('is units × their copied rate, or nothing until a rate is set', () => {
    expect(toPartnerPesewas(6, 35000)).toBe(210000)
    expect(toPartnerPesewas(null, 35000)).toBeNull()
    expect(toPartnerPesewas(2, null)).toBeNull()
  })
  it('counts units with the label the quote engine wrote, number and all', () => {
    expect(unitsText(6, '6 people')).toBe('6 people')
    expect(unitsText(1, '1 car')).toBe('1 car')
    expect(unitsText(6, 'people')).toBe('6 people')
    expect(unitsText(null, 'cars')).toBe('cars to confirm')
  })
})

describe('the deadline in words, Ghana time', () => {
  const now = new Date('2027-01-18T12:48:00Z')
  it('today, tomorrow, or a day', () => {
    expect(answerBy('2027-01-18T14:30:00Z', now)).toBe('14:30 today')
    expect(answerBy('2027-01-19T10:00:00Z', now)).toBe('10:00 tomorrow')
    expect(answerBy('2027-01-21T10:00:00Z', now)).toBe('10:00 on Thu 21 Jan')
    expect(shortDay('2027-01-18')).toBe('Mon 18 Jan')
  })
})

describe('the reasons a partner can give for no (D168)', () => {
  it('are four, and nothing else passes', () => {
    expect(Object.keys(PARTNER_REASONS)).toEqual(['full', 'closed', 'too_many', 'other'])
    expect(isPartnerReason('closed')).toBe(true)
    expect(isPartnerReason('weather')).toBe(false)
  })
  it('match the database check', () => {
    const sql = readFileSync('supabase/migrations/0046_partner_logins.sql', 'utf8')
    for (const r of Object.keys(PARTNER_REASONS)) expect(sql).toContain(`'${r}'`)
  })
})

describe('the partner\'s notice of an ask (D168)', () => {
  const n = askNotice({
    partnerName: 'Afrikiko Riverfront',
    code: 'SNCH-K7Q2',
    label: 'Riverside lunch',
    onDate: '2027-01-23',
    startTime: '12:30',
    units: 6,
    unitLabel: '6 people',
    toPartnerPesewas: 210000,
    dueAt: '2027-01-18T14:30:00Z',
    link: 'https://example.test/admin/afrikiko-riverfront',
    brand: BRAND
  }, new Date('2027-01-18T10:30:00Z'))
  it('says what, when, how many, what they are paid, by when, and the link', () => {
    expect(n.subject).toBe('Please answer by 14:30 today: Riverside lunch, Sat 23 Jan, 12:30 (SNCH-K7Q2)')
    expect(n.text).toContain('A guest has paid for Riverside lunch, Sat 23 Jan, 12:30, 6 people.')
    expect(n.text).toContain('You\'re paid GH₵2,100.00.')
    expect(n.text).toContain('https://example.test/admin/afrikiko-riverfront')
    expect(n.text).toContain('No answer by then counts as no')
  })
  it('fits a two-part SMS in plain characters', () => {
    const sms = gsmText(n.sms)
    expect(sms).not.toMatch(/₵/)
    expect(sms).toContain('GHS 2,100.00 to you')
    expect(sms.length).toBeLessThanOrEqual(306)
  })
  it('a surprise booking says so first, in the subject, the email and the SMS, and names nobody (D180)', () => {
    const base = { partnerName: 'Dodi World', code: 'SNCH-K7Q2', label: 'Island cruise', onDate: '2027-03-13', startTime: '14:00', units: 6, unitLabel: '6 people', toPartnerPesewas: 210000, dueAt: '2027-03-10T14:30:00Z', link: 'https://example.test/admin/dodi-world', brand: BRAND }
    const s = askNotice({ ...base, surprise: true }, new Date('2027-03-10T10:30:00Z'))
    expect(s.subject.startsWith('Surprise · Please answer by 14:30 today')).toBe(true)
    expect(s.text.split('\n')[0]).toBe('It\'s a SURPRISE: don\'t contact the person it\'s for. Reply only through us.')
    expect(s.sms).toContain('SURPRISE: don\'t contact the person it\'s for.')
    expect(gsmText(s.sms).length).toBeLessThanOrEqual(306)
    const plain = askNotice(base, new Date('2027-03-10T10:30:00Z'))
    expect(`${plain.subject}${plain.text}${plain.sms}`).not.toMatch(/surprise/i)
  })
  it('says the rate is still to confirm when there is none', () => {
    const m = askNotice({ partnerName: 'P', code: 'SNCH-1', label: 'Cake', onDate: '2027-01-23', startTime: '', units: 1, unitLabel: '1 group', toPartnerPesewas: null, dueAt: '2027-01-19T10:00:00Z', link: 'l', brand: { name: 'A', short: 'A', tagline: '' } }, new Date('2027-01-18T21:00:00Z'))
    expect(m.text).toContain('still to be confirmed')
    expect(m.sms).not.toContain('to you')
    expect(m.subject).toContain('10:00 tomorrow')
  })
})
