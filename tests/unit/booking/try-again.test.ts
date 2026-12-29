import { describe, expect, it } from 'vitest'
import { callNow, callSoon, messageState, messageWent, openSince, type MessageRow } from '../../../layers/booking/shared/utils/tryAgain'
import { attentionMessage } from '../../../layers/booking/shared/utils/attention'

/** #949, D398: a message to a partner or to staff, left by a stop or a refusal */
const now = new Date('2027-03-12T12:00:00Z')
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000)
const row = (o: Partial<MessageRow> & { since?: number, last?: number } = {}): MessageRow => ({ channel: 'email', status: 'failed', retry: false, cover: null, createdAt: ago(o.since ?? 11), updatedAt: ago(o.last ?? o.since ?? 11), ...o })
const state = (...rows: MessageRow[]) => messageState(rows, now)

describe('messageState', () => {
  it('begins what has no row, and leaves alone what went or was kept back on purpose', () => {
    expect(state()).toBe('new')
    for (const status of ['sent', 'held', 'unclear', 'delivered', 'read']) expect(state(row({ status, since: 600 }))).toBe('done')
  })
  it('takes up a stop part way and a refusal after 10 minutes, not before', () => {
    for (const status of ['sending', 'failed']) {
      expect(state(row({ status, since: 9 }))).toBe('waiting')
      expect(state(row({ status, since: 10 }))).toBe('due')
    }
  })
  it('then less and less often: two hours on, every half hour', () => {
    expect(state(row({ since: 120, last: 29 }))).toBe('waiting')
    expect(state(row({ since: 120, last: 30 }))).toBe('due')
  })
  it('gives up at 23 hours, inside the 24 Resend drops a repeat for', () => {
    expect(state(row({ since: 23 * 60 - 1, last: 400 }))).toBe('due')
    expect(state(row({ since: 23 * 60, last: 400 }))).toBe('gave_up')
    // One the server stopped on long ago, and nobody has looked at since
    expect(state(row({ status: 'sending', since: 3 * 24 * 60 }))).toBe('gave_up')
  })
  it('never tries what can\'t be sent', () => {
    for (const status of ['no_address', 'not_configured']) expect(state(row({ status }))).toBe('done')
  })
  it('a phone: a text covers a refused WhatsApp message, and a number Meta refuses for good isn\'t tried again', () => {
    const wa = row({ channel: 'whatsapp' })
    expect(state(wa, row({ channel: 'sms', status: 'sent' }))).toBe('done')
    expect(state(row({ channel: 'whatsapp', cover: 'sent' }))).toBe('done')
    expect(state(wa)).toBe('done')
    expect(state(wa, row({ channel: 'sms' }))).toBe('due')
    expect(state(row({ channel: 'whatsapp', retry: true }))).toBe('due')
    expect(messageWent([wa, row({ channel: 'sms', status: 'held' })])).toBe(true)
    expect(messageWent([wa, row({ channel: 'sms' })])).toBe(false)
  })
})

it('one refused for a day says what to do in its own words, not a Paystack notice\'s', () => {
  const m = attentionMessage({ kind: 'notice_failed', dedupeKey: 'untold:ask:1', bookingCode: 'SNCH-AAAAAA', reference: null, amountPesewas: null, detail: 'Call Dodi World.' }, 'https://x/y')
  expect(m.title).toBe('A message that matters hasn\'t gone')
  expect(m.text).toContain('Call Dodi World.')
  expect(m.text).not.toContain('Paystack notice')
})

describe('callNow: when a person calls rather than wait for a day of tries (#949, D398)', () => {
  const at = (iso: string) => new Date(iso)
  it('after an hour, not before, for tomorrow\'s stop, whatever the hour', () => {
    expect(callNow(at('2027-03-12T10:59:00Z'), '2027-03-13', now)).toBe(true)
    expect(callNow(at('2027-03-12T11:01:00Z'), '2027-03-13', now)).toBe(false)
    // Asked just after midnight, a day of tries would end at 23:20 (CI found this one)
    expect(callNow(at('2027-03-12T00:20:00Z'), '2027-03-13', at('2027-03-12T01:21:00Z'))).toBe(true)
  })
  it('for the day after, only when a day of tries would leave less than 12 hours to call', () => {
    expect(callNow(at('2027-03-12T13:01:00Z'), '2027-03-14', at('2027-03-12T15:00:00Z'))).toBe(true)
    expect(callNow(at('2027-03-12T13:00:00Z'), '2027-03-14', at('2027-03-12T15:00:00Z'))).toBe(false)
  })
  it('nothing open, nothing to call about', () => {
    expect(callNow(openSince([row({ status: 'sent', since: 600 })]), '2027-03-13', now)).toBe(false)
    expect(openSince([row({ since: 90 }), row({ channel: 'sms', since: 30 })])).toEqual(ago(90))
  })
})

describe('callSoon: a message that must be acted on by an hour (#1007, D462)', () => {
  const at = (t: string) => new Date(`2027-03-12T${t}:00Z`)
  it('after an hour of refusals when there is time', () => {
    expect(callSoon(at('10:00'), at('14:00'), at('10:59'))).toBe(false)
    expect(callSoon(at('10:00'), at('14:00'), at('11:00'))).toBe(true)
  })
  it('after half the time there was, when that is less', () => {
    expect(callSoon(at('10:00'), at('11:00'), at('10:29'))).toBe(false)
    expect(callSoon(at('10:00'), at('11:00'), at('10:30'))).toBe(true)
  })
  it('never while nothing has been refused', () => expect(callSoon(null, at('11:00'), at('10:59'))).toBe(false))
})
