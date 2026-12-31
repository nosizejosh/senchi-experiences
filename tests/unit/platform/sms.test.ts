import { afterEach, describe, expect, it, vi } from 'vitest'
import { arkesel, ghanaMobile, gsmText, sendSms, smsSettings, SmsRefused, SmsUnclear } from '../../../server/utils/sms'
import { receiptSms, type ReceiptInput } from '../../../layers/booking/shared/utils/receipt'

const env = { NUXT_SMS_PROVIDER: 'arkesel', NUXT_SMS_API_KEY: 'k-test', NUXT_SMS_SENDER_ID: 'SenchiTest', NUXT_MESSAGES_ALLOWLIST: '+233240000099' }

function fakeFetch(status = 200, json: unknown = { status: 'success', data: [{ recipient: '233240000099', id: 'abc-1' }] }) {
  const f = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', f)
  return f
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('SMS settings (#44, D102)', () => {
  it('names what is missing, and a sender ID the networks would refuse', () => {
    expect(smsSettings({}).missing).toEqual(['NUXT_SMS_PROVIDER (arkesel)', 'NUXT_SMS_API_KEY', 'NUXT_SMS_SENDER_ID (3-11 letters or digits)'])
    expect(smsSettings({ ...env, NUXT_SMS_SENDER_ID: 'Senchi Retreat' }).missing).toEqual(['NUXT_SMS_SENDER_ID (3-11 letters or digits)'])
    expect(smsSettings(env).missing).toEqual([])
  })
  it('takes a stand-in provider only on localhost and only while messages are not live', () => {
    expect(smsSettings({ ...env, NUXT_SMS_API_BASE: 'http://localhost:4011/' }).base).toBe('http://localhost:4011')
    expect(smsSettings({ ...env, NUXT_SMS_API_BASE: 'https://evil.example.com' }).base).toBeNull()
    expect(smsSettings({ ...env, NUXT_SMS_API_BASE: 'http://localhost:4011', NUXT_MESSAGES_LIVE: 'true' }).base).toBeNull()
  })
})

describe('sendSms', () => {
  it('sends an allowlisted Ghana number to Arkesel: key in the header, number without the plus', async () => {
    const f = fakeFetch()
    expect(await sendSms('024 000 0099', 'Hello', 'Receipt for SNCH-001', env)).toEqual({ status: 'sent', id: 'abc-1' })
    const [url, init] = f.mock.calls[0]!
    expect(url).toBe('https://sms.arkesel.com/api/v2/sms/send')
    expect((init.headers as Record<string, string>)['api-key']).toBe('k-test')
    expect(JSON.parse(String(init.body))).toEqual({ sender: 'SenchiTest', message: 'Hello', recipients: ['233240000099'] })
  })
  it('holds anyone not on the allowlist while messages are not live, and logs no number or text', async () => {
    const f = fakeFetch()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    expect((await sendSms('0241234567', 'Secret text', 'Receipt for SNCH-001', env)).status).toBe('held')
    expect(f).not.toHaveBeenCalled()
    const line = log.mock.calls.flat().join(' ')
    expect(line).toContain('[outbox] sms held')
    expect(line).not.toMatch(/241234567|Secret text/)
  })
  it('sends to anyone once messages are live', async () => {
    fakeFetch()
    expect((await sendSms('0241234567', 'Hi', 'x', { ...env, NUXT_MESSAGES_LIVE: 'true' })).status).toBe('sent')
  })
  it('has no route outside Ghana yet, and no number is no_address', async () => {
    const f = fakeFetch()
    expect(await sendSms('+447700900123', 'Hi', 'x', { ...env, NUXT_MESSAGES_LIVE: 'true' })).toEqual({ status: 'not_configured', error: 'No SMS route outside Ghana yet' })
    expect((await sendSms('not a phone', 'Hi', 'x', env)).status).toBe('no_address')
    expect((await sendSms('a@b.test', 'Hi', 'x', env)).status).toBe('no_address')
    expect(f).not.toHaveBeenCalled()
  })
  it('is not configured without the settings, and sends nothing', async () => {
    const f = fakeFetch()
    expect((await sendSms('0240000099', 'Hi', 'x', { NUXT_MESSAGES_ALLOWLIST: '+233240000099' })).status).toBe('not_configured')
    expect(f).not.toHaveBeenCalled()
  })
  it('takes only Ghana mobile numbers, on every network and however they were typed', () => {
    for (const ok of ['+233241234567', '+233201234567', '+233501234567', '+233271234567', '+233551234567', '+233561234567'])
      expect(ghanaMobile(ok)).toBe(ok)
    expect(ghanaMobile('+2330241234567')).toBe('+233241234567')
    for (const no of ['+233302123456', '+23324123456', '+2332412345678', '+447700900123'])
      expect(ghanaMobile(no)).toBeNull()
  })
  it('a landline or a short Ghana number is no_address and never reaches Arkesel; +233 0… is fixed and sent', async () => {
    const f = fakeFetch()
    expect(await sendSms('030 212 3456', 'Hi', 'x', env)).toEqual({ status: 'no_address', error: 'Not a Ghana mobile number' })
    expect((await sendSms('+233 24 000 009', 'Hi', 'x', env)).status).toBe('no_address')
    expect(f).not.toHaveBeenCalled()
    expect((await sendSms('+233 0 24 000 0099', 'Hi', 'x', env)).status).toBe('sent')
    expect(JSON.parse(String(f.mock.calls[0]![1].body)).recipients).toEqual(['233240000099'])
  })
  it('a 4xx with a reason is a clear refusal; a 5xx, a non-JSON answer or no answer is unclear', async () => {
    fakeFetch(402, { status: 'error', message: 'Insufficient balance' })
    await expect(arkesel('k', 'S').send('+233240000099', 'x')).rejects.toBeInstanceOf(SmsRefused)
    fakeFetch(502, { status: 'error', message: 'Bad gateway' })
    await expect(arkesel('k', 'S').send('+233240000099', 'x')).rejects.toBeInstanceOf(SmsUnclear)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>ok</html>', { status: 200 })))
    await expect(arkesel('k', 'S').send('+233240000099', 'x')).rejects.toBeInstanceOf(SmsUnclear)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('timed out', 'TimeoutError') }))
    expect(await sendSms('0240000099', 'Hi', 'x', env)).toEqual({ status: 'unclear', error: 'No answer from Arkesel: TimeoutError; not resent in case it went' })
  })
  it('a refusal is failed, with any number the provider echoes taken out', async () => {
    fakeFetch(402, { status: 'error', message: 'Insufficient balance to send to 233240000099' })
    const r = await sendSms('0240000099', 'Hi', 'x', env)
    expect(r.status).toBe('failed')
    expect(r.error).toContain('Arkesel refused (402)')
    expect(r.error).not.toContain('240000099')
  })
  it('reads the id however Arkesel shapes it', async () => {
    fakeFetch(200, { status: 'success', data: { id: 'one' } })
    expect(await arkesel('k', 'S').send('+233240000099', 'x')).toEqual({ id: 'one' })
    fakeFetch(200, { status: 'success', data: [] })
    expect(await arkesel('k', 'S').send('+233240000099', 'x')).toEqual({ id: null })
  })
})

describe('the receipt as an SMS', () => {
  const base: ReceiptInput = { kind: 'payment', brand: { name: 'Site Name', short: 'Site Name', tagline: '' }, sellerName: 'Seller Ltd', link: 'https://site.test/booking/SNCH-001?token=abc', code: 'SNCH-001', tripDate: '2027-03-10', amountPesewas: 34740, reference: 'SNCH-001-1', at: '2027-02-01T10:00:00Z', channel: 'mobile_money', paidPesewas: 34740, refundedPesewas: 0, towardPesewas: 34740, leftPesewas: 81060, totalPesewas: 115800, balanceDueDate: '2027-03-03' }
  it('a deposit: amount, reference, what is left by when, seller and link, in plain characters', () => {
    const t = receiptSms(base)
    expect(t).toBe('Site Name: GHS 347.40 paid for SNCH-001, ref SNCH-001-1. Paid GHS 347.40 of GHS 1,158.00. GHS 810.60 due by 3 Mar 2027. Sold by Seller Ltd. https://site.test/booking/SNCH-001?token=abc')
  })
  it('names in other letters become the plain alphabet the networks count one unit a character', () => {
    expect(gsmText('Kɔfi’s Café — Ɛkuɔ, Ŋmɛ: GH₵5 `{x}` [y] ~|^\\')).toBe("Kofi's Cafe - Ekuo, Nme: GHS 5 x y ")
    const t = gsmText(receiptSms({ ...base, brand: { name: 'Sɛnchi Café', short: 'Sɛnchi Café', tagline: '' } }))
    expect(t.startsWith('Senchi Cafe: GHS 347.40 paid')).toBe(true)
  })
  it('a refund, and a payment going straight back', () => {
    expect(receiptSms({ ...base, kind: 'refund', amountPesewas: 5000 })).toContain('Refund of GHS 50.00 for SNCH-001 is on its way to the account that paid SNCH-001-1.')
    const back = receiptSms({ ...base, goingBack: 'late_payment' })
    expect(back).toContain('The booking had ended, so this is being refunded in full.')
    expect(back).not.toContain('due by')
  })
  it('fits in two SMS parts with a real-length link, even with long names from settings', () => {
    const link = `https://experiences.example.com/booking/SNCH-001?token=${'x'.repeat(50)}`
    expect(receiptSms({ ...base, link, brand: { name: 'A'.repeat(80), short: 'A'.repeat(80), tagline: '' }, sellerName: 'B'.repeat(80) }).length).toBeLessThanOrEqual(306)
  })
})
