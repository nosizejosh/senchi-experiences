/**
 * Paystack API client.
 *
 * Senchi is a collect-only product: initialize checkout → guest pays on Paystack →
 * webhook confirms payment. Partner payouts live in server/services/payouts (D12).
 *
 * All amounts are in pesewas (Ghana cedis × 100) and must be positive integers.
 */

import { assertPaystackKeyAllowed } from './liveKeys'

export interface InitializeCheckoutParams {
  /** Amount in pesewas — Ghana cedis × 100, must be a positive integer. */
  amountPesewas: number
  email: string
  /** Format: <booking-code>-<attempt-number>, e.g. SNCH-ABC1-1 */
  reference: string
  bookingCode: string
  name?: string
  callbackUrl?: string
  /** Partners' shares, a flat amount to each subaccount (#67, D290); the main account keeps the rest and bears Paystack's fee */
  split?: { subaccount: string, share: number }[]
}

export interface InitializeCheckoutResult {
  authorizationUrl: string
  accessCode: string
  reference: string
}

export interface VerifyTransactionResult {
  status: 'success' | 'failed' | 'abandoned' | 'pending'
  /** Amount in pesewas */
  amount: number
  currency: string
  reference: string
  transactionId: number
  paidAt: string | null
  channel: string
  metadata: Record<string, unknown>
  /** What Paystack's record says went to each subaccount (#67); null when it shows no split */
  splitShares: { subaccount: string, amountPesewas: number }[] | null
}

export interface CreateRefundResult {
  id: number
  transactionId: number
  /** Amount in pesewas */
  amount: number
  currency: string
  status: string
}

/**
 * Paystack's API, or a stand-in for the smoke test (#37): only with a test
 * key (`sk_test_…`) and only on this machine, so a live key always talks to
 * Paystack. Set with NUXT_PAYSTACK_API_BASE=http://localhost:4010.
 *
 * Every Paystack call starts here, so this is where a live key outside
 * production is refused (D132, `liveKeys.ts`): nothing is sent.
 */
export function paystackBase(secretKey: string): string {
  assertPaystackKeyAllowed(secretKey)
  const o = process.env.NUXT_PAYSTACK_API_BASE
  return o && secretKey.startsWith('sk_test_') && /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(o) ? o : 'https://api.paystack.co'
}

/** Initialise a Paystack hosted checkout session. */
export async function initializeCheckout(
  params: InitializeCheckoutParams,
  secretKey: string
): Promise<InitializeCheckoutResult> {
  if (!Number.isInteger(params.amountPesewas) || params.amountPesewas <= 0) {
    throw new Error('amountPesewas must be a positive integer')
  }

  const body: Record<string, unknown> = {
    amount: params.amountPesewas,
    email: params.email,
    reference: params.reference,
    currency: 'GHS',
    channels: ['mobile_money', 'card'],
    metadata: { booking_code: params.bookingCode }
  }
  if (params.name) body.customer = { name: params.name }
  if (params.callbackUrl) body.callback_url = params.callbackUrl
  if (params.split?.length) {
    const total = params.split.reduce((n, s) => n + s.share, 0)
    if (params.split.some(s => !Number.isInteger(s.share) || s.share <= 0) || total > params.amountPesewas) throw new Error('Split shares must be positive whole pesewas within the amount')
    body.split = { name: params.reference, type: 'flat', currency: 'GHS', bearer_type: 'account', subaccounts: params.split }
  }

  const data = await $fetch<{
    status: boolean
    message: string
    data: { authorization_url: string; access_code: string; reference: string }
  }>(`${paystackBase(secretKey)}/transaction/initialize`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
    body
  })

  if (!data.status) throw new Error(data.message ?? 'Paystack initialize failed')

  return {
    authorizationUrl: data.data.authorization_url,
    accessCode: data.data.access_code,
    reference: data.data.reference
  }
}

/** Verify a Paystack transaction by reference. */
export async function verifyTransaction(
  reference: string,
  secretKey: string
): Promise<VerifyTransactionResult> {
  const data = await $fetch<{
    status: boolean
    message: string
    data: {
      status: string
      amount: number
      currency: string
      reference: string
      id: number
      paid_at: string | null
      channel: string
      metadata: Record<string, unknown>
      split?: { shares?: { subaccounts?: { subaccount_code?: string, amount?: number | string }[] } } | null
    }
  }>(`${paystackBase(secretKey)}/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secretKey}` }
  })

  if (!data.status) throw new Error(data.message ?? 'Paystack verify failed')

  return {
    status: data.data.status as VerifyTransactionResult['status'],
    amount: data.data.amount,
    currency: data.data.currency,
    reference: data.data.reference,
    transactionId: data.data.id,
    paidAt: data.data.paid_at,
    channel: data.data.channel,
    metadata: data.data.metadata ?? {},
    splitShares: splitSharesOf(data.data.split)
  }
}

/** The shares on a payment's record, as Paystack documents its split object; anything unreadable is null, never a guess */
export function splitSharesOf(split: unknown): VerifyTransactionResult['splitShares'] {
  const list = (split as { shares?: { subaccounts?: unknown } } | null | undefined)?.shares?.subaccounts
  if (!Array.isArray(list) || !list.length) return null
  const out = (list as { subaccount_code?: unknown, amount?: unknown }[]).map(s => ({ subaccount: String(s?.subaccount_code ?? ''), amountPesewas: Number(s?.amount) }))
  return out.every(s => s.subaccount && Number.isInteger(s.amountPesewas) && s.amountPesewas >= 0) ? out : null
}

/**
 * Paystack was asked for a refund and gave no clear answer (#752, D318): the
 * connection dropped, it answered 5xx, or its answer can't be read. The money
 * may have gone, so whoever catches this never marks the refund failed and
 * never sends it again: a person looks in Paystack first.
 */
export class RefundUnclear extends Error {
  constructor(options?: ErrorOptions) {
    super('Paystack gave no clear answer to this refund, so it may have gone.', options)
    this.name = 'RefundUnclear'
  }
}

/**
 * Create a Paystack refund. Throws `RefundUnclear` when Paystack may have
 * taken it; any other error means nothing went out (Paystack said no with a
 * 4xx or `status: false`, or the request was never made).
 * @param amountPesewas Partial refund amount in pesewas; omit for a full refund.
 * @param reference Our own reference for it (#777, D341), so its notice can name it: 8 to 64 letters, digits, - and _,
 * never used twice. Paystack refuses one it has seen (409), and then that refund exists: no clear answer to this one.
 */
export async function createRefund(
  transactionId: number,
  secretKey: string,
  amountPesewas?: number,
  reference?: string
): Promise<CreateRefundResult> {
  if (amountPesewas !== undefined && (!Number.isInteger(amountPesewas) || amountPesewas <= 0)) {
    throw new Error('amountPesewas must be a positive integer')
  }

  const body: Record<string, unknown> = { transaction: transactionId }
  if (amountPesewas !== undefined) body.amount = amountPesewas
  if (reference) body.reference = reference

  // A live key outside production is refused here, before anything is sent (D132)
  const url = `${paystackBase(secretKey)}/refund`
  type Answer = {
    status: boolean
    message: string
    data: {
      id: number
      transaction: { id: number } | number
      amount: number
      currency: string
      status: string
    }
  }
  const data = await $fetch<Answer>(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
    body,
    // Never sent again by the client itself, and never left hanging: 30 seconds with no answer is no clear answer
    retry: 0,
    timeout: 30_000
  }).catch((err: { statusCode?: number, response?: { status?: number } }) => {
    // Only a 4xx is a no; a 408 is a timeout, not an answer, and a 409 says a refund with this reference is there already
    const status = err?.statusCode ?? err?.response?.status
    if (status && status >= 400 && status < 500 && status !== 408 && !(status === 409 && reference)) throw err
    throw new RefundUnclear({ cause: err })
  })

  // Said with a 200, but as clear a no as a 4xx, and callers may tell them by the status code (`refundItem()`)
  if (data?.status === false) throw Object.assign(new Error(data.message ?? 'Paystack refund failed'), { statusCode: 400 })
  if (!data?.status || !data.data?.id) throw new RefundUnclear()

  const tx = data.data.transaction

  return {
    id: data.data.id,
    transactionId: typeof tx === 'number' ? tx : tx?.id ?? transactionId,
    amount: data.data.amount,
    currency: data.data.currency,
    status: data.data.status
  }
}

/** A refund we asked for, or are about to: what tells it apart in Paystack's list */
export interface OwnRefund {
  transactionId: number
  /** What it is for, in pesewas */
  amountPesewas: number
  /** The whole payment: sent without an amount, as Paystack prefers */
  full: boolean
  /** Our own reference for it, never used for another */
  reference: string
}

/**
 * Asks Paystack for a refund by our own reference (#778, D368): the refund,
 * or null when Paystack says it has none. Anything else throws
 * `RefundUnclear`: no answer, an answer that can't be read, or one that
 * isn't this refund (another payment or amount, or more than one), so a
 * filter Paystack ignored is never taken for a yes or a no. Its docs show
 * only a found one, as a list; an empty list is the one no taken here.
 */
export async function findRefund(r: Pick<OwnRefund, 'transactionId' | 'amountPesewas' | 'reference'>, secretKey: string): Promise<CreateRefundResult | null> {
  type Listed = { id?: number, reference?: string | null, transaction?: number | string | { id?: number } | null, amount?: number | string, currency?: string, status?: string }
  let res: { status: boolean, data: Listed[] }
  try {
    res = await $fetch<{ status: boolean, data: Listed[] }>(`${paystackBase(secretKey)}/refund`, {
      headers: { Authorization: `Bearer ${secretKey}` },
      query: { reference: r.reference },
      retry: 0,
      timeout: 10_000
    })
  }
  // A key this environment may not use counts too: whoever asks isn't told, so nothing is known
  catch (err) { throw new RefundUnclear({ cause: err }) }
  if (res?.status !== true || !Array.isArray(res.data)) throw new RefundUnclear()
  if (!res.data.length) return null
  const x = res.data[0]!
  const transactionId = Number(x.transaction && typeof x.transaction === 'object' ? x.transaction.id : x.transaction)
  const same = res.data.length === 1 && Number.isInteger(x.id) && transactionId === r.transactionId && Number(x.amount) === r.amountPesewas
    && (x.reference == null || x.reference.toLowerCase() === r.reference.toLowerCase())
  if (!same) throw new RefundUnclear()
  return { id: x.id!, transactionId, amount: r.amountPesewas, currency: x.currency ?? 'GHS', status: x.status ?? 'pending' }
}

/** How a refund came to be known: Paystack answered; it was there when asked for by our reference; or it wasn't, and was sent once more */
export type RefundOutcome = CreateRefundResult & { how: 'sent' | 'found' | 'sent_again' }

/**
 * Sends a refund and closes a lost answer by itself (#778, D368). With no
 * clear answer it asks Paystack for our reference: there, so that is the
 * answer; clearly not there, so it is sent once more with the same reference,
 * which Paystack refuses (409) if the first got through after all; after any
 * trouble with that one it is asked for again before anything is believed. Throws
 * `RefundUnclear` only when it is still not known, and any other error when
 * Paystack said no. `askFirst`: it may have been sent before (the server
 * stopped), so Paystack is asked before anything is sent.
 */
export async function refundOnce(r: OwnRefund, secretKey: string, opts: { askFirst?: boolean } = {}): Promise<RefundOutcome> {
  const send = () => createRefund(r.transactionId, secretKey, r.full ? undefined : r.amountPesewas, r.reference)
  if (!opts.askFirst) {
    try {
      return { ...await send(), how: 'sent' }
    }
    catch (err) {
      if (!(err instanceof RefundUnclear)) throw err
    }
  }
  const there = await findRefund(r, secretKey)
  if (there) return { ...there, how: 'found' }
  try {
    return { ...await send(), how: 'sent_again' }
  }
  catch (err) {
    // Whatever it says, the first one may have got there meanwhile: a 409, or a no because it did (nothing left to give back)
    const now = await findRefund(r, secretKey)
    if (now) return { ...now, how: 'found' }
    // A no to the second send is a no only when nothing was sent moments ago that may still land
    if (!opts.askFirst && !(err instanceof RefundUnclear)) throw new RefundUnclear({ cause: err })
    throw err
  }
}

export interface ListedTransaction {
  id: number
  reference: string
  amount: number
  currency: string
  /** success | failed | abandoned | reversed | ongoing | pending … */
  status: string
  paidAt: string | null
}

/**
 * Every Paystack transaction created between `from` and `to` (ISO times),
 * page by page (#312). References, amounts and statuses only; the customer
 * Paystack returns is dropped here. Stops at 50 pages of 100.
 */
export async function listTransactions(from: string, to: string, secretKey: string): Promise<ListedTransaction[]> {
  const out: ListedTransaction[] = []
  for (let page = 1; page <= 50; page++) {
    const res = await $fetch<{
      status: boolean
      message: string
      data: Array<{ id: number, reference: string, amount: number, currency: string, status: string, paid_at: string | null }>
      meta?: { pageCount?: number }
    }>(`${paystackBase(secretKey)}/transaction`, {
      headers: { Authorization: `Bearer ${secretKey}` },
      query: { from, to, perPage: 100, page }
    })
    if (!res.status) throw new Error(res.message ?? 'Paystack list failed')
    for (const t of res.data) out.push({ id: t.id, reference: t.reference, amount: t.amount, currency: t.currency, status: t.status, paidAt: t.paid_at })
    if (!res.data.length || page >= (res.meta?.pageCount ?? 1)) break
  }
  return out
}
