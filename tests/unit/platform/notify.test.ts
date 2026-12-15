/**
 * The guest message dispatcher (#401, D148): WhatsApp first once it exists,
 * email as the copy, SMS only when nothing else got through; once per
 * channel; an audit row per attempt with no address or text.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { channelsFor, MessageRetry, notifyGuest, reached, type GuestMessage } from '../../../server/utils/notify'

const email = vi.fn()
const sms = vi.fn()
const audits: Record<string, unknown>[] = []
vi.mock('../../../server/utils/drivers', () => ({ resendInstance: { emails: { send: (...a: unknown[]) => email(...a) } } }))
vi.mock('../../../server/utils/sms', () => ({ sendSms: (...a: unknown[]) => sms(...a) }))
vi.mock('../../../server/utils/auditLogger', () => ({ logAuditEvent: async (e: Record<string, unknown>) => { audits.push(e) } }))


/** An in-memory ledger with the receipt table's claim rules */
function ledger (start: Record<string, string> = {}) {
  const rows: Record<string, { status: string, error?: string | null, providerId?: string | null }> = Object.fromEntries(Object.entries(start).map(([c, s]) => [c, { status: s }]))
  return {
    rows,
    claim: async (c: string) => {
      const r = rows[c]
      if (!r) { rows[c] = { status: 'sending' }; return { claimed: true as const } }
      if (r.status === 'failed' || r.status === 'not_configured') { r.status = 'sending'; return { claimed: true as const } }
      return { claimed: false as const, status: r.status }
    },
    mark: async (c: string, status: string, extra: { error?: string | null, providerId?: string | null } = {}) => { rows[c] = { status, ...extra } }
  }
}

const content: GuestMessage['content'] = {
  email: () => ({ subject: 'Receipt: GH₵100.00 paid for SNCH-1', text: 'Paid', from: 'Site <n@site.test>', idempotencyKey: 'receipt-payment-1' }),
  sms: () => ({ text: 'GHS 100.00 paid for SNCH-1', label: 'Receipt for SNCH-1' })
}
const msg = (to: GuestMessage['to'], l = ledger()) => ({ m: { kind: 'payment_receipt' as const, booking: { id: 'b-1', code: 'SNCH-1' }, to, content, ledger: l }, l })

const SENT = { data: { id: 're_1' }, error: null }
const HELD = { data: { id: 'outbox' }, error: null }

beforeEach(() => {
  email.mockReset().mockResolvedValue(SENT)
  sms.mockReset().mockResolvedValue({ status: 'sent', id: 'ark-1' })
  audits.length = 0
})

describe('which channels a message tries (#401)', () => {
  it('WhatsApp only once it is ready and there is a phone; email as the copy; SMS last', () => {
    expect(channelsFor({ email: 'a@b.test', phone: '+233240000001' })).toEqual(['email', 'sms'])
    expect(channelsFor({ email: 'a@b.test', phone: '+233240000001' }, true)).toEqual(['whatsapp', 'email', 'sms'])
    expect(channelsFor({ email: 'a@b.test', phone: null }, true)).toEqual(['email'])
    expect(channelsFor({ email: null, phone: null })).toEqual([])
  })
  it('sent, unclear, held and being sent count as reached; nothing else does', () => {
    expect(['sent', 'unclear', 'held', 'sending'].every(o => reached(o as never))).toBe(true)
    expect(['failed', 'not_configured', 'no_address', 'skipped', undefined].some(o => reached(o as never))).toBe(false)
  })
})

describe('notifyGuest (#401, D148)', () => {
  it('email only: sends the email, no SMS', async () => {
    const { m, l } = msg({ email: 'guest@gmail.com', phone: null })
    const r = await notifyGuest(m)
    expect(r.outcomes).toEqual({ email: 'sent' })
    expect(email).toHaveBeenCalledWith(expect.objectContaining({ to: 'guest@gmail.com', from: 'Site <n@site.test>' }), { idempotencyKey: 'receipt-payment-1' })
    expect(sms).not.toHaveBeenCalled()
    expect(l.rows.email).toMatchObject({ status: 'sent', providerId: 're_1' })
  })

  it('phone only: WhatsApp is skipped until #43, so it goes by SMS', async () => {
    const { m, l } = msg({ email: null, phone: '+233240000001' })
    const r = await notifyGuest(m)
    expect(r.outcomes).toEqual({ whatsapp: 'skipped', sms: 'sent' })
    expect(sms).toHaveBeenCalledWith('+233240000001', 'GHS 100.00 paid for SNCH-1', 'Receipt for SNCH-1')
    expect(l.rows.sms?.status).toBe('sent')
  })

  it('both, and the email went (or was held by the outbox): no SMS', async () => {
    expect((await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }).m)).outcomes.sms).toBeUndefined()
    email.mockResolvedValue(HELD)
    const r = await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }).m)
    expect(r.outcomes).toEqual({ whatsapp: 'skipped', email: 'held' })
    expect(sms).not.toHaveBeenCalled()
  })

  it('both, and email isn\'t set up: SMS carries it', async () => {
    email.mockResolvedValue({ data: null, error: { name: 'missing_api_key', message: 'no key' } })
    const { m, l } = msg({ email: 'g@gmail.com', phone: '+233240000001' })
    expect((await notifyGuest(m)).outcomes).toEqual({ whatsapp: 'skipped', email: 'not_configured', sms: 'sent' })
    expect(l.rows.email).toMatchObject({ status: 'not_configured', error: 'NUXT_RESEND_API_KEY not set' })
  })

  it('both, and the email is refused: SMS goes now, the job retries only the email', async () => {
    email.mockResolvedValueOnce({ data: null, error: { name: 'validation_error', message: 'Bad from for g@gmail.com' } })
    const l = ledger()
    await expect(notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, l).m)).rejects.toBeInstanceOf(MessageRetry)
    expect(l.rows.email).toMatchObject({ status: 'failed', error: 'Bad from for [email]' })
    expect(l.rows.sms?.status).toBe('sent')
    const r = await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, l).m)
    expect(r.outcomes).toEqual({ whatsapp: 'skipped', email: 'sent' })
    expect(sms).toHaveBeenCalledTimes(1)
    expect(email).toHaveBeenCalledTimes(2)
  })

  it('a refused SMS with no email is retried; an unclear one counts as sent and is never resent', async () => {
    sms.mockResolvedValueOnce({ status: 'failed', error: 'Arkesel refused (402): no credit' })
    const l = ledger()
    await expect(notifyGuest(msg({ email: null, phone: '+233240000001' }, l).m)).rejects.toThrow('sms failed')
    sms.mockResolvedValueOnce({ status: 'unclear', error: 'Unclear answer from Arkesel (502); not resent in case it went' })
    expect((await notifyGuest(msg({ email: null, phone: '+233240000001' }, l).m)).outcomes.sms).toBe('unclear')
    expect(l.rows.sms?.status).toBe('sent')
    await notifyGuest(msg({ email: null, phone: '+233240000001' }, l).m)
    expect(sms).toHaveBeenCalledTimes(2)
  })

  it('a send that throws may have gone: unclear, stored as sent, never resent', async () => {
    email.mockRejectedValueOnce(new Error('socket hang up'))
    const l = ledger()
    expect((await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, l).m)).outcomes).toEqual({ whatsapp: 'skipped', email: 'unclear' })
    expect(sms).not.toHaveBeenCalled()
    expect(l.rows.email?.status).toBe('sent')
  })

  it('once per channel: a repeat, or one another job is sending, sends nothing and writes no audit row', async () => {
    const l = ledger({ email: 'sent' })
    expect((await notifyGuest(msg({ email: 'g@gmail.com', phone: null }, l).m)).outcomes).toEqual({ email: 'sent' })
    const busy = ledger({ email: 'sending' })
    expect((await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, busy).m)).outcomes).toEqual({ whatsapp: 'skipped', email: 'sending' })
    expect(email).not.toHaveBeenCalled()
    expect(sms).not.toHaveBeenCalled()
    expect(audits).toEqual([])
  })

  it('no email and no phone: recorded once as no_address on the email line', async () => {
    const { m, l } = msg({ email: null, phone: null })
    expect((await notifyGuest(m)).outcomes).toEqual({ email: 'no_address' })
    expect(l.rows.email?.status).toBe('no_address')
    expect((await notifyGuest(m)).outcomes).toEqual({ email: 'no_address' })
    expect(audits).toHaveLength(1)
  })

  it('settings missing: not_configured with their names, and the next channel tries', async () => {
    const { m, l } = msg({ email: 'g@gmail.com', phone: '+233240000001' })
    m.content = { ...content, email: () => ({ missing: ['NUXT_APP_NOTIFY_EMAIL'] }) }
    expect((await notifyGuest(m)).outcomes).toEqual({ whatsapp: 'skipped', email: 'not_configured', sms: 'sent' })
    expect(l.rows.email?.error).toBe('Not set: NUXT_APP_NOTIFY_EMAIL')
    expect(email).not.toHaveBeenCalled()
  })

  it('one audit row per attempt: kind, booking, channel and outcome, never an address, number or the text', async () => {
    email.mockResolvedValue({ data: null, error: { name: 'x', message: 'Refused g@gmail.com' } })
    await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }).m).catch(() => {})
    expect(audits.map(a => [a.category, a.action, a.targetType, a.targetId, a.status])).toEqual([
      ['messages', 'payment_receipt', 'booking', 'b-1', 'failure'],
      ['messages', 'payment_receipt', 'booking', 'b-1', 'success']
    ])
    const all = JSON.stringify(audits)
    expect(all).not.toMatch(/gmail|233240000001|GHS 100|Paid/)
    expect(JSON.parse(String(audits[1]!.details))).toEqual({ code: 'SNCH-1', channel: 'sms', outcome: 'sent' })
  })

  it('a held message is audited as held, not sent (D88)', async () => {
    email.mockResolvedValue(HELD)
    await notifyGuest(msg({ email: 'g@gmail.com', phone: null }).m)
    expect(audits[0]!.status).toBe('held')
  })
})
