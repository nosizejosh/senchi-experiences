/**
 * The guest message dispatcher (#401, D148): WhatsApp first once it exists,
 * SMS when WhatsApp didn't reach the phone, the email as the copy; once per
 * channel; an event per attempt with no address or text.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { channelsFor, MessageRetry, notifyGuest, payerContact, reached, type GuestMessage } from '../../../server/utils/notify'

const email = vi.fn()
const sms = vi.fn()
interface Said { action: string, kind?: string, subject?: { type: string, id: string }, outcome?: string, facts?: Record<string, unknown> }
const said: Said[] = []
vi.mock('../../../server/utils/drivers', () => ({ resendInstance: { emails: { send: (...a: unknown[]) => email(...a) } } }))
vi.mock('../../../server/utils/sms', () => ({ sendSms: (...a: unknown[]) => sms(...a) }))
const wa = { on: false, send: vi.fn(), covered: [] as Array<string | null> }
vi.mock('../../../server/utils/whatsapp', () => ({ whatsappOn: () => wa.on }))
vi.mock('../../../server/utils/messageLog', () => ({ sendTemplate: (...a: unknown[]) => wa.send(...a), markCovered: async (_t: unknown, c: string | null) => { wa.covered.push(c) }, auditMessage: async () => {} }))
vi.mock('../../../layers/activity/server/utils/trace', () => ({ trace: async (e: Said) => { said.push(e) } }))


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
type To = { email: string | null, phone: string | null }
/** A message to a second payer (their own details); the organiser case is tested through payerContact */
const msg = (to: To, l = ledger()) => ({
  m: { kind: 'payment_receipt' as const, subject: 'pay-1', booking: { id: 'b-1', code: 'SNCH-1', contactEmail: 'organiser@gmail.com', contactPhone: '+233240000777' }, payer: { isOrganiser: false, ...to }, content, ledger: l } as GuestMessage,
  l
})

const SENT = { data: { id: 're_1' }, error: null }
const HELD = { data: { id: 'outbox' }, error: null }

beforeEach(() => {
  email.mockReset().mockResolvedValue(SENT)
  sms.mockReset().mockResolvedValue({ status: 'sent', id: 'ark-1' })
  said.length = 0
  wa.on = false
  wa.covered.length = 0
  wa.send.mockReset().mockResolvedValue({ outcome: 'sent', retry: false })
})

describe('which channels a message tries (#401)', () => {
  it('WhatsApp only while it is on; SMS to the phone, then the email as the copy', () => {
    expect(channelsFor({ email: 'a@b.test', phone: '+233240000001' }, true)).toEqual(['whatsapp', 'sms', 'email'])
    expect(channelsFor({ email: 'a@b.test', phone: null }, true)).toEqual(['email'])
    expect(channelsFor({ email: 'a@b.test', phone: '+233240000001' })).toEqual(['sms', 'email'])
    expect(channelsFor({ email: 'a@b.test', phone: null })).toEqual(['email'])
    expect(channelsFor({ email: null, phone: '+233240000001' })).toEqual(['sms'])
    expect(channelsFor({ email: null, phone: null })).toEqual([])
  })
  it('the organiser is reached on the booking\'s contact, any other payer on their own details', () => {
    const b = { id: 'b', code: 'C', contactEmail: 'org@gmail.com', contactPhone: '+233240000777' }
    expect(payerContact(b, { isOrganiser: true, email: 'stale@gmail.com', phone: null })).toEqual({ email: 'org@gmail.com', phone: '+233240000777' })
    expect(payerContact(b, { isOrganiser: false, email: 'p2@gmail.com', phone: '' })).toEqual({ email: 'p2@gmail.com', phone: null })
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

  it('both, with WhatsApp off: an SMS to the phone and the email as the copy, SMS first', async () => {
    const order: string[] = []
    sms.mockImplementation(async () => { order.push('sms'); return { status: 'sent', id: 'ark-1' } })
    email.mockImplementation(async () => { order.push('email'); return SENT })
    const r = await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }).m)
    expect(r.outcomes).toEqual({ whatsapp: 'skipped', sms: 'sent', email: 'sent' })
    expect(order).toEqual(['sms', 'email'])
  })

  it('both, and email isn\'t set up: the SMS still goes, the email is not_configured', async () => {
    email.mockResolvedValue({ data: null, error: { name: 'missing_api_key', message: 'no key' } })
    const { m, l } = msg({ email: 'g@gmail.com', phone: '+233240000001' })
    expect((await notifyGuest(m)).outcomes).toEqual({ whatsapp: 'skipped', sms: 'sent', email: 'not_configured' })
    expect(l.rows.email).toMatchObject({ status: 'not_configured', error: 'NUXT_RESEND_API_KEY not set' })
  })

  it('both, and the email is refused: the SMS went, the job retries only the email', async () => {
    email.mockResolvedValueOnce({ data: null, error: { name: 'validation_error', message: 'Bad from for g@gmail.com' } })
    const l = ledger()
    await expect(notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, l).m)).rejects.toBeInstanceOf(MessageRetry)
    expect(l.rows.email).toMatchObject({ status: 'failed', error: 'Bad from for [email]' })
    expect(l.rows.sms?.status).toBe('sent')
    const r = await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, l).m)
    expect(r.outcomes).toEqual({ whatsapp: 'skipped', sms: 'sent', email: 'sent' })
    expect(sms).toHaveBeenCalledTimes(1)
    expect(email).toHaveBeenCalledTimes(2)
  })

  it('a held SMS is final: the email copy still goes, and a retry sends no second SMS', async () => {
    sms.mockResolvedValue({ status: 'held', error: 'Held by the outbox: NUXT_MESSAGES_LIVE is off' })
    const l = ledger()
    expect((await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, l).m)).outcomes).toEqual({ whatsapp: 'skipped', sms: 'held', email: 'sent' })
    await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, l).m)
    expect(sms).toHaveBeenCalledTimes(1)
    expect(email).toHaveBeenCalledTimes(1)
  })

  it('a refused SMS is retried; an unclear one counts as sent and is never resent', async () => {
    sms.mockResolvedValueOnce({ status: 'failed', error: 'Arkesel refused (402): no credit' })
    const l = ledger()
    await expect(notifyGuest(msg({ email: null, phone: '+233240000001' }, l).m)).rejects.toThrow('sms failed')
    sms.mockResolvedValueOnce({ status: 'unclear', error: 'Unclear answer from Arkesel (502); not resent in case it went' })
    expect((await notifyGuest(msg({ email: null, phone: '+233240000001' }, l).m)).outcomes.sms).toBe('unclear')
    expect(l.rows.sms?.status).toBe('sent')
    await notifyGuest(msg({ email: null, phone: '+233240000001' }, l).m)
    expect(sms).toHaveBeenCalledTimes(2)
  })

  it('an email send that throws is failed and retried (the idempotency key guards a repeat); a text that throws is unclear, never resent', async () => {
    email.mockRejectedValueOnce(new Error('getaddrinfo ENOTFOUND for g@gmail.com'))
    const l = ledger()
    await expect(notifyGuest(msg({ email: 'g@gmail.com', phone: null }, l).m)).rejects.toBeInstanceOf(MessageRetry)
    expect(l.rows.email).toMatchObject({ status: 'failed', error: 'getaddrinfo ENOTFOUND for [email]' })
    expect((await notifyGuest(msg({ email: 'g@gmail.com', phone: null }, l).m)).outcomes).toEqual({ email: 'sent' })
    expect(email).toHaveBeenCalledTimes(2)
    sms.mockRejectedValueOnce(new Error('socket hang up'))
    const t = ledger()
    expect((await notifyGuest(msg({ email: null, phone: '+233240000001' }, t).m)).outcomes.sms).toBe('unclear')
    expect(t.rows.sms?.status).toBe('sent')
    await notifyGuest(msg({ email: null, phone: '+233240000001' }, t).m)
    expect(sms).toHaveBeenCalledTimes(1)
  })

  it('once per channel: a repeat, or one another job is sending, sends nothing and writes no audit row', async () => {
    const l = ledger({ email: 'sent', sms: 'sent' })
    expect((await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, l).m)).outcomes).toEqual({ whatsapp: 'skipped', sms: 'sent', email: 'sent' })
    const busy = ledger({ email: 'sending', sms: 'sending' })
    await expect(notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, busy).m)).rejects.toThrow('sms sending, email sending; another job has it, looking again later')
    expect(busy.rows).toEqual({ email: { status: 'sending' }, sms: { status: 'sending' } })
    expect(email).not.toHaveBeenCalled()
    expect(sms).not.toHaveBeenCalled()
    expect(said).toEqual([])
  })

  it('no email and no phone: recorded once as no_address on the email line', async () => {
    const { m, l } = msg({ email: null, phone: null })
    expect((await notifyGuest(m)).outcomes).toEqual({ email: 'no_address' })
    expect(l.rows.email?.status).toBe('no_address')
    expect((await notifyGuest(m)).outcomes).toEqual({ email: 'no_address' })
    expect(said).toHaveLength(1)
  })

  it('settings missing: not_configured with their names, and nothing sent on that channel', async () => {
    const { m, l } = msg({ email: 'g@gmail.com', phone: '+233240000001' })
    m.content = { ...content, email: () => ({ missing: ['NUXT_APP_NOTIFY_EMAIL'] }) }
    expect((await notifyGuest(m)).outcomes).toEqual({ whatsapp: 'skipped', sms: 'sent', email: 'not_configured' })
    expect(l.rows.email?.error).toBe('Not set: NUXT_APP_NOTIFY_EMAIL')
    expect(email).not.toHaveBeenCalled()
  })

  it('one event per attempt: kind, booking, channel and outcome, never an address, number or the text', async () => {
    email.mockResolvedValue({ data: null, error: { name: 'x', message: 'Refused g@gmail.com' } })
    await notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }).m).catch(() => {})
    expect(said.map(a => [a.kind, a.action, a.subject?.type, a.subject?.id, a.outcome])).toEqual([
      ['message', 'payment_receipt', 'booking', 'b-1', 'success'],
      ['message', 'payment_receipt', 'booking', 'b-1', 'failure']
    ])
    const all = JSON.stringify(said)
    expect(all).not.toMatch(/gmail|233240000001|GHS 100|Paid/)
    expect(said[0]!.facts).toEqual({ code: 'SNCH-1', channel: 'sms', outcome: 'sent' })
    expect(said[1]!.facts).toEqual({ code: 'SNCH-1', channel: 'email', outcome: 'failed', error: 'Refused [email]' })
  })

  it('a message that can\'t be written is failed and retried, never recorded as sent', async () => {
    const t = msg({ email: null, phone: '+233240000001' })
    t.m.content = { ...content, sms: () => { throw new Error('bad date') } }
    await expect(notifyGuest(t.m)).rejects.toBeInstanceOf(MessageRetry)
    expect(t.l.rows.sms?.status).toBe('failed')
    expect(sms).not.toHaveBeenCalled()
    const { m, l } = msg({ email: 'g@gmail.com', phone: null })
    m.content = { ...content, email: () => { throw new Error('Cannot read properties of null (reading amountPesewas)') } }
    await expect(notifyGuest(m)).rejects.toBeInstanceOf(MessageRetry)
    expect(l.rows.email).toMatchObject({ status: 'failed', error: 'Could not write the message: Cannot read properties of null (reading amountPesewas)' })
    expect(email).not.toHaveBeenCalled()
    m.content = content
    expect((await notifyGuest(m)).outcomes).toEqual({ email: 'sent' })
  })

  it('a held message is audited as held, not sent (D88)', async () => {
    email.mockResolvedValue(HELD)
    await notifyGuest(msg({ email: 'g@gmail.com', phone: null }).m)
    expect(said[0]!.outcome).toBe('held')
  })
})

describe('WhatsApp first while it is on (#43, D299)', () => {
  const both = { email: 'g@gmail.com', phone: '+233240000001' }
  beforeEach(() => { wa.on = true })

  it('off: nothing asks for it, and the text goes as before', async () => {
    wa.on = false
    expect((await notifyGuest(msg(both).m)).outcomes).toEqual({ whatsapp: 'skipped', sms: 'sent', email: 'sent' })
    expect(wa.send).not.toHaveBeenCalled()
  })
  it('there: no text beside it, the email still the copy, and the text\'s words go with it for later', async () => {
    expect((await notifyGuest(msg(both).m)).outcomes).toEqual({ whatsapp: 'sent', email: 'sent' })
    expect(sms).not.toHaveBeenCalled()
    expect(wa.send.mock.calls[0]![3]).toBe('GHS 100.00 paid for SNCH-1')
  })
  it('held, unclear or skipped: held and unclear bring no text; skipped (no template, a STOP) does', async () => {
    for (const [outcome, texts] of [['held', 0], ['unclear', 0], ['skipped', 1]] as const) {
      sms.mockClear()
      wa.send.mockResolvedValue({ outcome, retry: false })
      await notifyGuest(msg(both).m)
      expect(sms, outcome).toHaveBeenCalledTimes(texts)
    }
  })
  it('refused: a text covers it, marked before it goes, and the job isn\'t run again', async () => {
    wa.send.mockResolvedValue({ outcome: 'failed', retry: true })
    expect((await notifyGuest(msg(both).m)).outcomes).toEqual({ whatsapp: 'failed', sms: 'sent', email: 'sent' })
    expect(wa.covered).toEqual(['sending', 'sent'])
  })
  it('refused for now with no way to text: tried again; refused for good: not', async () => {
    sms.mockResolvedValue({ status: 'not_configured', error: 'No SMS route outside Ghana yet' })
    wa.send.mockResolvedValue({ outcome: 'failed', retry: true })
    await expect(notifyGuest(msg({ email: null, phone: '+447700900123' }).m)).rejects.toBeInstanceOf(MessageRetry)
    expect(wa.covered.at(-1)).toBeNull()
    wa.send.mockResolvedValue({ outcome: 'failed', retry: false })
    expect((await notifyGuest(msg({ email: null, phone: '+447700900123' }).m)).outcomes.whatsapp).toBe('failed')
  })
  it('our own trouble with it (the words, the database) still brings the text', async () => {
    wa.send.mockRejectedValue(new Error('db down'))
    expect((await notifyGuest(msg(both).m)).outcomes.sms).toBe('sent')
  })
  it('another job is sending it: come back, and no text meanwhile', async () => {
    wa.send.mockResolvedValue({ outcome: 'sending', retry: false })
    await expect(notifyGuest(msg(both).m)).rejects.toThrow('another job has it')
    expect(sms).not.toHaveBeenCalled()
  })

  /* #817, D349: jobs that look for work in their own ledger must find WhatsApp there */
  describe('the caller\'s ledger notes WhatsApp once it has the message', () => {
    const noting = () => {
      const l = ledger()
      const noted: Array<{ status: string, after: string[] }> = []
      return { l: { ...l, noteWhatsApp: async (status: string) => { noted.push({ status, after: Object.keys(l.rows) }) } }, noted }
    }
    beforeEach(() => { wa.on = true })

    it.each([['sent', 'sent'], ['unclear', 'sent'], ['held', 'held']])('%s is noted as %s, with no text', async (outcome, noted) => {
      wa.send.mockResolvedValue({ outcome, retry: false })
      const n = noting()
      await notifyGuest(msg({ email: null, phone: '+233240000001' }, n.l).m)
      expect(n.noted).toEqual([{ status: noted, after: [] }])
      expect(sms).not.toHaveBeenCalled()
    })

    it('noted after the email copy, even one refused: a crash in between never hides an email still to send', async () => {
      email.mockResolvedValueOnce({ data: null, error: { name: 'validation_error', message: 'No' } })
      const n = noting()
      await expect(notifyGuest(msg({ email: 'g@gmail.com', phone: '+233240000001' }, n.l).m)).rejects.toBeInstanceOf(MessageRetry)
      expect(n.noted).toEqual([{ status: 'sent', after: ['email'] }])
      expect(n.l.rows.email?.status).toBe('failed')
    })

    it.each(['sending', 'failed', 'skipped', 'not_configured'])('%s isn\'t noted: the job must look again, or a text has it', async (outcome) => {
      wa.send.mockResolvedValue({ outcome, retry: false })
      const n = noting()
      await notifyGuest(msg({ email: null, phone: '+233240000001' }, n.l).m).catch(() => {})
      expect(n.noted).toEqual([])
    })
  })
})
