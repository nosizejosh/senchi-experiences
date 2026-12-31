import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attentionMessage } from '../../../layers/booking/shared/utils/attention'
import { createRefund, findRefund, refundOnce, RefundUnclear } from '../../../layers/payments/server/utils/paystack'

const SECRET = 'sk_test_x'
const answered = (statusCode: number) => Object.assign(new Error(`[POST] "/refund": ${statusCode}`), { name: 'FetchError', statusCode, data: { message: 'x' } })

describe('what Paystack said to a refund (#752, D318)', () => {
  beforeEach(() => { vi.stubGlobal('$fetch', vi.fn()) })
  afterEach(() => { vi.unstubAllGlobals() })
  const said = async (e: unknown) => {
    vi.mocked($fetch).mockRejectedValue(e)
    return createRefund(1, SECRET, 100).then(() => 'sent', err => err instanceof RefundUnclear ? 'unclear' : 'no')
  }

  it('a 4xx is a no: nothing went out', async () => {
    for (const s of [400, 401, 403, 404, 422, 429]) expect(await said(answered(s)), String(s)).toBe('no')
  })

  it('a dropped connection, a timeout or a 5xx is no clear answer', async () => {
    expect(await said(Object.assign(new Error('<no response> fetch failed'), { name: 'FetchError' }))).toBe('unclear')
    for (const s of [408, 500, 502, 503, 504, 520]) expect(await said(answered(s)), String(s)).toBe('unclear')
  })

  it('goes with our own reference, and one Paystack has already is there, not refused (#777)', async () => {
    vi.mocked($fetch).mockResolvedValue({ status: true, data: { id: 1, transaction: 1, amount: 100, currency: 'GHS', status: 'pending' } })
    await createRefund(1, SECRET, 100, 'ours-0001')
    expect(vi.mocked($fetch).mock.calls[0]![1]!.body).toEqual({ transaction: 1, amount: 100, reference: 'ours-0001' })
    vi.mocked($fetch).mockRejectedValue(answered(409))
    await expect(createRefund(1, SECRET, 100, 'ours-0001')).rejects.toBeInstanceOf(RefundUnclear)
    // Without one of ours, a 409 is Paystack's no as before
    expect(await said(answered(409))).toBe('no')
  })

  it('an answer that can\'t be read is no clear answer; status false is a no', async () => {
    for (const body of ['<html>', '', null, {}, { status: true, message: 'queued' }, { status: true, data: {} }]) {
      vi.mocked($fetch).mockResolvedValue(body)
      await expect(createRefund(1, SECRET), JSON.stringify(body)).rejects.toBeInstanceOf(RefundUnclear)
    }
    vi.mocked($fetch).mockResolvedValue({ status: false, message: 'Refund not allowed' })
    // The in-stay order's own handling tells a no by its 4xx
    await expect(createRefund(1, SECRET)).rejects.toMatchObject({ message: 'Refund not allowed', statusCode: 400 })
  })

  it('a taken refund whose answer leaves out the transaction is still taken', async () => {
    vi.mocked($fetch).mockResolvedValue({ status: true, message: 'queued', data: { id: 9, transaction: null, amount: 100, currency: 'GHS', status: 'pending' } })
    expect(await createRefund(7, SECRET, 100)).toMatchObject({ id: 9, transactionId: 7 })
  })

  it('is never sent again by the client, nor left hanging', async () => {
    vi.mocked($fetch).mockResolvedValue({ status: true, data: { id: 1, transaction: 1, amount: 1, currency: 'GHS', status: 'pending' } })
    await createRefund(1, SECRET)
    expect(vi.mocked($fetch).mock.calls[0]![1]).toMatchObject({ retry: 0, timeout: 30_000 })
  })

  it('a request never made is not unclear: a live key here is refused first (D132)', async () => {
    await expect(createRefund(1, 'sk_live_x', 100)).rejects.not.toBeInstanceOf(RefundUnclear)
    expect($fetch).not.toHaveBeenCalled()
  })
})

describe('a lost answer, asked for by our own reference (#778, D368)', () => {
  const R = { transactionId: 7, amountPesewas: 100, full: false, reference: 'ours-0001' }
  /** Paystack's list, as its docs show it: no reference on each, the payment as a number */
  const list = (...data: object[]) => ({ status: true, message: 'Refunds retrieved', data, meta: { total: data.length } })
  const mine = { id: 3018284, transaction: 7, amount: 100, currency: 'GHS', status: 'processed' }
  const took = { status: true, data: { id: 9, transaction: { id: 7 }, amount: 100, currency: 'GHS', status: 'pending' } }
  const gone = Object.assign(new Error('fetch failed'), { name: 'FetchError' })
  /** Paystack's answers in order; what was asked, as GET or POST */
  const script = (...answers: unknown[]) => {
    const f = vi.fn()
    for (const a of answers) {
      if (a instanceof Error) f.mockRejectedValueOnce(a)
      else f.mockResolvedValueOnce(a)
    }
    vi.stubGlobal('$fetch', f)
    return () => f.mock.calls.map(c => c[1]?.method ?? 'GET').join()
  }
  const outcome = (p: Promise<unknown>) => p.then(x => x, err => err instanceof RefundUnclear ? 'unclear' : 'no')
  afterEach(() => { vi.unstubAllGlobals() })

  it('is found only when the list has this refund and nothing else', async () => {
    script(list(mine))
    expect(await findRefund(R, SECRET)).toMatchObject({ id: 3018284, status: 'processed', transactionId: 7 })
    expect(vi.mocked($fetch).mock.calls[0]![1]).toMatchObject({ query: { reference: 'ours-0001' }, retry: 0 })
    script(list({ ...mine, reference: 'OURS-0001', transaction: { id: 7 }, amount: '100' }))
    expect(await findRefund(R, SECRET)).toMatchObject({ id: 3018284 })
    script(list())
    expect(await findRefund(R, SECRET)).toBeNull()
  })
  it('is not known when the answer could be about another, or can\'t be read', async () => {
    for (const a of [list({ ...mine, transaction: 8 }), list({ ...mine, amount: 200 }), list({ ...mine, reference: 'theirs-01' }), list(mine, mine), list({ ...mine, id: undefined }), list({ id: 1 }), { status: false }, { status: true }, null, '<html>', gone, answered(404), answered(500)]) {
      script(a)
      expect(await outcome(findRefund(R, SECRET)), JSON.stringify(a)).toBe('unclear')
    }
    expect(await outcome(findRefund(R, 'sk_live_x'))).toBe('unclear')
  })
  it('a clear answer is the end of it: Paystack isn\'t asked again', async () => {
    let asked = script(took)
    expect(await refundOnce(R, SECRET)).toMatchObject({ id: 9, how: 'sent' })
    expect(asked()).toBe('POST')
    asked = script(answered(400))
    expect(await outcome(refundOnce(R, SECRET))).toBe('no')
    expect(asked()).toBe('POST')
  })
  it('lost and there: found, never sent again', async () => {
    const asked = script(gone, list(mine))
    expect(await refundOnce(R, SECRET)).toMatchObject({ id: 3018284, how: 'found' })
    expect(asked()).toBe('POST,GET')
  })
  it('lost and clearly not there: sent once more, with the same reference', async () => {
    const asked = script(gone, list(), took)
    expect(await refundOnce(R, SECRET)).toMatchObject({ id: 9, how: 'sent_again' })
    expect(asked()).toBe('POST,GET,POST')
    expect(vi.mocked($fetch).mock.calls[2]![1]!.body).toEqual({ transaction: 7, amount: 100, reference: 'ours-0001' })
  })
  it('the first got there meanwhile: the 409 is looked up, not taken for a no', async () => {
    const asked = script(gone, list(), answered(409), list(mine))
    expect(await refundOnce(R, SECRET)).toMatchObject({ id: 3018284, how: 'found' })
    expect(asked()).toBe('POST,GET,POST,GET')
  })
  it('a no to the second send may be because the first got there: never taken for a no', async () => {
    script(gone, list(), answered(400), list(mine))
    expect(await refundOnce(R, SECRET)).toMatchObject({ id: 3018284, how: 'found' })
    const asked = script(gone, list(), answered(400), list())
    expect(await outcome(refundOnce(R, SECRET))).toBe('unclear')
    expect(asked()).toBe('POST,GET,POST,GET')
    // Ten minutes on, after a stop, nothing can still be landing: a no is a no
    script(list(), answered(400), list())
    expect(await outcome(refundOnce(R, SECRET, { askFirst: true }))).toBe('no')
  })
  it('never more than two sends, whatever comes back', async () => {
    let asked = script(gone, list(), gone, list())
    expect(await outcome(refundOnce(R, SECRET))).toBe('unclear')
    expect(asked()).toBe('POST,GET,POST,GET')
    asked = script(gone, gone)
    expect(await outcome(refundOnce(R, SECRET))).toBe('unclear')
    expect(asked()).toBe('POST,GET')
  })
  it('one that may have gone before a stop is looked for before anything is sent', async () => {
    let asked = script(list(mine))
    expect(await refundOnce(R, SECRET, { askFirst: true })).toMatchObject({ how: 'found' })
    expect(asked()).toBe('GET')
    asked = script(list(), took)
    expect(await refundOnce(R, SECRET, { askFirst: true })).toMatchObject({ how: 'sent_again' })
    expect(asked()).toBe('GET,POST')
    asked = script(gone)
    expect(await outcome(refundOnce(R, SECRET, { askFirst: true }))).toBe('unclear')
    expect(asked()).toBe('GET')
  })
})

describe('every path that sends a refund knows about no clear answer (#752)', () => {
  const root = join(__dirname, '../../..')
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    if (n === 'node_modules' || n.startsWith('.')) return []
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []
  })

  it('a file that asks for a refund handles RefundUnclear', () => {
    const asking = [...files(join(root, 'layers')), ...files(join(root, 'server'))]
      .map(p => ({ name: relative(root, p).replace(/\\/g, '/'), text: readFileSync(p, 'utf8') }))
      .filter(f => /\b(await|return) (sendRefund|refundPayment|createRefund|refundOnce)\(/.test(f.text))
    expect(asking.length).toBeGreaterThan(7)
    expect(asking.filter(f => !/instanceof RefundUnclear/.test(f.text)).map(f => f.name)).toEqual([])
  })
})

describe('the message about it', () => {
  const say = (kind: string, dedupeKey: string) => attentionMessage({ kind, dedupeKey, bookingCode: 'SNCH-7KQ2MD', reference: 'SNCH-7KQ2MD-1', amountPesewas: 6000, detail: 'x' }, 'x')

  it('never says to refund it from the site: it may have gone', () => {
    for (const [kind, key] of [['refund_not_started', 'refund_unsent:1'], ['refund_not_started', 'in_stay_unclear:1'], ['refund_not_started', 'console_refund_unclear:TEST-1:2'], ['refund_failed', 'gift_refund_unclear:1'], ['refund_failed', 'refund_failed_unclear:1']] as const) {
      const m = say(kind, key)
      expect(m.subject).toContain('may or may not have gone')
      expect(m.text).toContain('Look for the refund in Paystack')
      expect(m.text).not.toContain('card 3')
    }
  })

  it('news that could be about either of two says to look, never to send (#777)', () => {
    const m = say('notice_mismatch', 'refund_unmatched:1:processed')
    expect(m.subject).toContain('could be about more than one')
    expect(m.text).toContain('Don\'t send it again from the site')
  })

  it('a refund Paystack refused still says to refund it', () => {
    expect(say('refund_not_started', 'refund_not_started:1').text).toContain('card 3')
  })
})
