import { PAYSTACK_FEE_GH } from '../../../catalogue/shared/utils/pricing'
import { lineNetPesewas } from './payouts'

/**
 * Gift cards, referral and affiliate codes (#62, D170, D171): the dashboard
 * settings, their bounds and the card rules. Pure and unit-tested
 * (tests/unit/booking/codes.test.ts). Every amount is integer pesewas.
 * Fixed here, never a setting (D170): a card is never cashed or moved, and
 * is issued only on a payment the server verified.
 */

export interface GiftCardSettings {
  selling: boolean
  presetsPesewas: number[]
  minPesewas: number
  maxPesewas: number
  validMonths: number
  refundDays: number
  extendDays: number
  /** Hosts a card can pay; null = every host */
  hostIds: string[] | null
  triesPerMinute: number
  triesPerDayPerBooking: number
  cardsPerBuyerPerDay: number
  dailyAlertPesewas: number
}
export interface ReferralSettings {
  enabled: boolean
  friendOffPesewas: number
  friendMinPesewas: number
  referrerRewardPesewas: number
  referrerCapPerYear: number
  codeAfter: 'completed_trip' | 'paid_booking'
  /** What a part refund of the friend's trip does to the gift card (#845, D367) */
  partRefund: PartRefund
}
/** After part of a trip is refunded (#845, D367): what is earned on it falls in proportion to what was kept, or stays whole while anything was */
export type PartRefund = 'in_proportion' | 'whole'
export type ShareKind = 'margin_percent' | 'fixed'
export interface AffiliateSettings {
  enabled: boolean
  shareKind: ShareKind
  /** Basis points of margin (1000 = 10%) for margin_percent, pesewas for fixed */
  shareValue: number
  guestOffPesewas: number
  linkDays: number
  minPayoutPesewas: number
  /** What a part refund of the trip does to the share, of margin or fixed (#845, D367) */
  partRefund: PartRefund
}
/** Founding guests (#65, D315): invitations to a host's own rooms in its first weeks */
export interface FoundingSettings {
  enabled: boolean
  /** Percent off the room rate, whole */
  percentOff: number
  /** The first night a founding guest can arrive, YYYY-MM-DD; needed before it can be on */
  startsOn: string | null
  /** Arrivals count for this many weeks from then */
  weeks: number
  /** Founding stays at most, over every invitation */
  maxStays: number
  /** Hosts whose own rooms it is for; null = every host */
  hostIds: string[] | null
  /** What we ask in return, said before they book. Never a review: Google bars reviews given for a discount (D315) */
  asks: string
}
export interface CodeSettings { giftCards: GiftCardSettings, referral: ReferralSettings, affiliate: AffiliateSettings, founding: FoundingSettings }

/** D170 and D171's first values: estimates until Finance and Growth set them; everything starts off */
export const DEFAULT_CODE_SETTINGS: CodeSettings = {
  giftCards: {
    selling: false,
    presetsPesewas: [30000, 50000, 100000, 200000],
    minPesewas: 20000,
    maxPesewas: 500000,
    validMonths: 12,
    refundDays: 14,
    extendDays: 30,
    hostIds: null,
    triesPerMinute: 10,
    triesPerDayPerBooking: 30,
    cardsPerBuyerPerDay: 5,
    dailyAlertPesewas: 1000000
  },
  referral: { enabled: false, friendOffPesewas: 10000, friendMinPesewas: 50000, referrerRewardPesewas: 10000, referrerCapPerYear: 10, codeAfter: 'completed_trip', partRefund: 'in_proportion' },
  affiliate: { enabled: false, shareKind: 'margin_percent', shareValue: 1000, guestOffPesewas: 0, linkDays: 30, minPayoutPesewas: 5000, partRefund: 'in_proportion' },
  // The launch playbook's offer (D315): 25% off the room for the first 10 weeks, 24 stays
  founding: { enabled: false, percentOff: 25, startsOn: null, weeks: 10, maxStays: 24, hostIds: null, asks: 'After your stay, a 10-minute call with us about how it went, and photos only if you say yes on the day.' }
}

const CEDI = 100
const PART_REFUNDS: PartRefund[] = ['in_proportion', 'whole']
type Problem = { field: string, message: string }
const hostsOk = (h: unknown) => h === null || (Array.isArray(h) && h.length > 0 && h.every(x => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)))
const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d

const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n)
function within(out: Problem[], field: string, v: unknown, lo: number, hi: number, unit: 'cedis' | 'plain' | 'percent' = 'plain') {
  const show = (n: number) => unit === 'cedis' ? `GH₵${(n / CEDI).toLocaleString('en-GH')}` : unit === 'percent' ? `${n / 100}%` : String(n)
  if (!whole(v) || v < lo || v > hi) out.push({ field, message: `Between ${show(lo)} and ${show(hi)}` })
  else if (unit === 'cedis' && v % CEDI !== 0) out.push({ field, message: 'Whole cedis only' })
}

/**
 * Every problem with a settings value against the bounds in D170 and D171.
 * The server refuses a save with any problem, so a typo can't sell a
 * GH₵2,000,000 card.
 */
export function settingsProblems(s: CodeSettings): Problem[] {
  const out: Problem[] = []
  const g = s?.giftCards
  const r = s?.referral
  const a = s?.affiliate
  const f = s?.founding
  if (!g || !r || !a || !f) return [{ field: 'settings', message: 'Gift cards, referral, affiliate and founding guest settings are all needed' }]
  if (typeof g.selling !== 'boolean') out.push({ field: 'giftCards.selling', message: 'On or off' })
  within(out, 'giftCards.minPesewas', g.minPesewas, 50 * CEDI, 20000 * CEDI, 'cedis')
  within(out, 'giftCards.maxPesewas', g.maxPesewas, 50 * CEDI, 20000 * CEDI, 'cedis')
  if (whole(g.minPesewas) && whole(g.maxPesewas) && g.minPesewas > g.maxPesewas) out.push({ field: 'giftCards.maxPesewas', message: 'At least the smallest amount' })
  if (!Array.isArray(g.presetsPesewas) || g.presetsPesewas.length > 6) out.push({ field: 'giftCards.presetsPesewas', message: 'Up to 6 amounts' })
  else {
    for (const p of g.presetsPesewas) {
      if (!whole(p) || p % CEDI !== 0 || p < g.minPesewas || p > g.maxPesewas) out.push({ field: 'giftCards.presetsPesewas', message: 'Each a whole cedi amount within the range' })
    }
    if (new Set(g.presetsPesewas).size !== g.presetsPesewas.length) out.push({ field: 'giftCards.presetsPesewas', message: 'No amount twice' })
  }
  // 0 means a card never runs out (#549: expiry is a setting, for the accountant's answer on Act 987)
  within(out, 'giftCards.validMonths', g.validMonths, 0, 36)
  within(out, 'giftCards.refundDays', g.refundDays, 0, 30)
  within(out, 'giftCards.extendDays', g.extendDays, 0, 365)
  if (!hostsOk(g.hostIds)) out.push({ field: 'giftCards.hostIds', message: 'Every host, or one or more hosts' })
  within(out, 'giftCards.triesPerMinute', g.triesPerMinute, 1, 60)
  within(out, 'giftCards.triesPerDayPerBooking', g.triesPerDayPerBooking, 1, 200)
  within(out, 'giftCards.cardsPerBuyerPerDay', g.cardsPerBuyerPerDay, 1, 50)
  within(out, 'giftCards.dailyAlertPesewas', g.dailyAlertPesewas, 0, 100_000_000 * CEDI, 'cedis')

  if (typeof r.enabled !== 'boolean') out.push({ field: 'referral.enabled', message: 'On or off' })
  within(out, 'referral.friendOffPesewas', r.friendOffPesewas, 0, 1000 * CEDI, 'cedis')
  within(out, 'referral.friendMinPesewas', r.friendMinPesewas, 0, 10000 * CEDI, 'cedis')
  within(out, 'referral.referrerRewardPesewas', r.referrerRewardPesewas, 0, 1000 * CEDI, 'cedis')
  within(out, 'referral.referrerCapPerYear', r.referrerCapPerYear, 1, 100)
  if (!['completed_trip', 'paid_booking'].includes(r.codeAfter)) out.push({ field: 'referral.codeAfter', message: 'The first completed trip, or the first paid booking' })
  if (!PART_REFUNDS.includes(r.partRefund)) out.push({ field: 'referral.partRefund', message: 'Falls in proportion, or stays whole' })
  if (whole(r.friendOffPesewas) && whole(r.friendMinPesewas) && r.friendMinPesewas > 0 && r.friendOffPesewas >= r.friendMinPesewas) out.push({ field: 'referral.friendOffPesewas', message: 'Less than the minimum booking, so a guest always pays something' })

  if (typeof a.enabled !== 'boolean') out.push({ field: 'affiliate.enabled', message: 'On or off' })
  if (!['margin_percent', 'fixed'].includes(a.shareKind)) out.push({ field: 'affiliate.shareKind', message: 'A share of margin, or a fixed amount' })
  else if (a.shareKind === 'margin_percent') within(out, 'affiliate.shareValue', a.shareValue, 0, 5000, 'percent')
  else within(out, 'affiliate.shareValue', a.shareValue, 0, 1000 * CEDI, 'cedis')
  within(out, 'affiliate.guestOffPesewas', a.guestOffPesewas, 0, 1000 * CEDI, 'cedis')
  within(out, 'affiliate.linkDays', a.linkDays, 1, 90)
  within(out, 'affiliate.minPayoutPesewas', a.minPayoutPesewas, 0, 1000 * CEDI, 'cedis')
  if (!PART_REFUNDS.includes(a.partRefund)) out.push({ field: 'affiliate.partRefund', message: 'Falls in proportion, or stays whole' })

  if (typeof f.enabled !== 'boolean') out.push({ field: 'founding.enabled', message: 'On or off' })
  within(out, 'founding.percentOff', f.percentOff, 5, 50)
  within(out, 'founding.weeks', f.weeks, 1, 52)
  within(out, 'founding.maxStays', f.maxStays, 1, 200)
  if (f.startsOn !== null && !isDate(f.startsOn)) out.push({ field: 'founding.startsOn', message: 'A date' })
  if (f.enabled === true && !f.startsOn) out.push({ field: 'founding.startsOn', message: 'Choose the first night before turning it on' })
  if (!hostsOk(f.hostIds)) out.push({ field: 'founding.hostIds', message: 'Every host, or one or more hosts' })
  const asks = typeof f.asks === 'string' ? f.asks.trim() : ''
  if (asks.length < 10 || asks.length > 300) out.push({ field: 'founding.asks', message: 'Say what you ask in return, in 10 to 300 characters' })
  else if (/\breviews?\b/i.test(asks)) out.push({ field: 'founding.asks', message: 'Don\'t ask for a review in return for money off: Google bars it and takes such reviews down. Ask every guest for one, separately' })
  return out
}

/** Only the known settings of one group, over its first values: anything else sent or stored is dropped */
function known<T extends object>(defaults: T, given: unknown): T {
  const g = (given && typeof given === 'object' && !Array.isArray(given) ? given : {}) as Record<string, unknown>
  const out = { ...defaults } as Record<string, unknown>
  for (const k of Object.keys(defaults)) if (k in g) out[k] = g[k]
  return out as T
}

/** Stored (or sent) settings over the defaults, so a setting added later has its first value */
export function withDefaults(stored: unknown): CodeSettings {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>
  return {
    giftCards: known(DEFAULT_CODE_SETTINGS.giftCards, s.giftCards),
    referral: known(DEFAULT_CODE_SETTINGS.referral, s.referral),
    affiliate: known(DEFAULT_CODE_SETTINGS.affiliate, s.affiliate),
    founding: known(DEFAULT_CODE_SETTINGS.founding, s.founding)
  }
}

/** What changed, setting by setting, for the review before saving and the history */
export function settingsDiff(before: CodeSettings, after: CodeSettings): Array<{ field: string, before: unknown, after: unknown }> {
  const out: Array<{ field: string, before: unknown, after: unknown }> = []
  for (const group of ['giftCards', 'referral', 'affiliate', 'founding'] as const) {
    const b = before[group] as unknown as Record<string, unknown>
    const a = after[group] as unknown as Record<string, unknown>
    for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
      if (JSON.stringify(b[k]) !== JSON.stringify(a[k])) out.push({ field: `${group}.${k}`, before: b[k], after: a[k] })
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Gift cards (D170)
// ---------------------------------------------------------------------------

/** Crockford's base32 without I, L, O and U: easy to read out and type */
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** `SNX-XXXX-XXXX-XXXX`: 12 characters from 12 random bytes (each byte picks one of 32; 32 divides 256, so no bias), 60 bits (D170) */
export function giftCardCode(random: Uint8Array): string {
  if (random.length < 12) throw new Error('12 random bytes needed')
  const c = Array.from(random.slice(0, 12), b => CODE_ALPHABET[b % 32]).join('')
  return `SNX-${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`
}

/** A typed code tidied: upper case, O as 0, I and L as 1, dashes put back; null if it can't be a card */
export function normaliseGiftCode(typed: string): string | null {
  const raw = String(typed ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  const body = raw.startsWith('SNX') ? raw.slice(3) : raw
  if (!/^[0-9A-HJKMNP-TV-Z]{12}$/.test(body)) return null
  return `SNX-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8)}`
}

/** True when a typed code looks like a gift card rather than an offer code (for the Book sheet's code box) */
export const looksLikeGiftCard = (typed: string) => /^\s*SNX[\s-]?/i.test(String(typed ?? ''))

/** Whether an amount may be sold: a preset, or a whole cedi amount within the range */
export function cardAmountOk(amount: unknown, g: GiftCardSettings): amount is number {
  return whole(amount) && amount % CEDI === 0 && amount >= g.minPesewas && amount <= g.maxPesewas
}

const addMonths = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + n)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return d.toISOString().slice(0, 10)
}
const plusDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The terms a card copies when it is made (D170): they never change with the settings */
/** A card with no end date (valid_until is required): the furthest day a date holds */
export const NO_END = '9999-12-31'

export function cardTerms(today: string, g: GiftCardSettings) {
  return {
    validUntil: g.validMonths === 0 ? NO_END : addMonths(today, g.validMonths),
    refundUntil: g.refundDays > 0 ? plusDays(today, g.refundDays) : null,
    extendDays: g.extendDays,
    hostIds: g.hostIds
  }
}

/** After a booking refund goes back onto a card: its use-by date is at least `extendDays` away */
export const extendedUntil = (validUntil: string, today: string, extendDays: number) => {
  const floor = plusDays(today, extendDays)
  return floor > validUntil ? floor : validUntil
}

export type SpendRefusal = 'not_found' | 'not_active' | 'frozen' | 'expired' | 'empty' | 'wrong_host'
/** Why a card can't pay, or null when it can; `today` is Ghana's date */
export function spendRefusal(card: { status: string, balancePesewas: number, validUntil: string, hostIds: string[] | null } | null, hostId: string, today: string): SpendRefusal | null {
  if (!card) return 'not_found'
  if (card.status === 'frozen') return 'frozen'
  if (card.status !== 'active') return 'not_active'
  if (card.validUntil < today) return 'expired'
  if (card.balancePesewas <= 0) return 'empty'
  if (card.hostIds && !card.hostIds.includes(hostId)) return 'wrong_host'
  return null
}

export const SPEND_MESSAGE: Record<SpendRefusal, string> = {
  not_found: 'I can\'t find that gift card. Check the code and try again.',
  not_active: 'That gift card can\'t be used.',
  frozen: 'That gift card is on hold. Ask 82Brands about it.',
  expired: 'That gift card has run out of time.',
  empty: 'There\'s nothing left on that gift card.',
  wrong_host: 'That gift card can\'t pay for this booking.'
}

/** How much a card pays now: the smaller of its balance and what is due */
export const cardPays = (balancePesewas: number, duePesewas: number) => Math.max(0, Math.min(balancePesewas, duePesewas))

/** Whether a card not used at all can still go back to the buyer (D170) */
export function buyerRefundable(card: { status: string, source: string, amountPesewas: number, balancePesewas: number, refundUntil: string | null, used: boolean }, today: string) {
  return card.status === 'active' && card.source === 'sale' && !card.used && card.balancePesewas === card.amountPesewas && !!card.refundUntil && today <= card.refundUntil
}

// ---------------------------------------------------------------------------
// Affiliates (D171)
// ---------------------------------------------------------------------------

/** What an affiliate earns on a booking under the terms it copied: a share of margin (rounded down), or the fixed amount */
export function affiliateShare(marginPesewas: number, share: { kind: ShareKind, value: number }) {
  // A fixed amount a booking is that amount, as D171 offers it; a share of margin is never below 0
  if (share.kind === 'fixed') return Math.max(0, share.value)
  if (marginPesewas <= 0) return 0
  return Math.max(0, Math.floor(marginPesewas * share.value / 10000))
}

/** A trip's own money (#845, D367): what it costs, and what came in for it and stays. In-stay orders are in neither */
export interface TripKept { keptPesewas: number, totalPesewas: number }

/** An amount earned on a trip, after what was refunded of it (#845, D367): nothing when nothing was kept, else in proportion (rounded down), or whole */
export function afterRefund(amountPesewas: number, trip: TripKept, rule: PartRefund): number {
  if (trip.keptPesewas <= 0) return 0
  if (rule === 'whole' || trip.keptPesewas >= trip.totalPesewas) return amountPesewas
  return Math.floor(amountPesewas * trip.keptPesewas / trip.totalPesewas)
}

// ---------------------------------------------------------------------------
// Referral codes, margins and offer codes (D171)
// ---------------------------------------------------------------------------

/** `AMA7K2Q`, shown as AMA-7K2Q: up to 3 letters of the first name, then 4 random characters */
export function referralCode(firstName: string, random: Uint8Array): string {
  const letters = String(firstName ?? '').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3)
  const prefix = letters.length >= 2 ? letters : 'FRND'
  return prefix + Array.from(random.slice(0, 4), b => CODE_ALPHABET[b % 32]).join('')
}
export const showReferralCode = (code: string) => code.replace(/^([A-Z]+)([0-9A-Z]{4})$/, '$1-$2')

/**
 * What 82Brands kept on a booking, for an affiliate's share: what each
 * partner stop sold for less what the partner is paid for it, less the money
 * off, less Paystack's fee on what came in by Paystack. Only stops still on
 * the booking count. Never below 0.
 */
export function bookingMargin(lines: Array<{ amountPesewas: number | null, units: number | null, unitNetPesewas: number | null, netPesewas?: number | null, status: string, taxPesewas?: number }>, discountPesewas: number, paystackInPesewas: number, fee = PAYSTACK_FEE_GH) {
  return marginOfBooking(lines, discountPesewas, paystackInPesewas, fee).marginPesewas
}

/**
 * The taxes counted against an affiliate's margin (#568, D215): each stop's,
 * less the part paid by gift cards taxed at their sale, whose taxes were
 * charged when the card was bought and aren't owed again. Shared by each
 * stop's part of the booking's total, to the nearest pesewa as the monthly totals do.
 */
export function taxesLessCardPart(taxPesewas: number[], cardTaxedPesewas: number, totalPesewas: number): number[] {
  if (!(cardTaxedPesewas > 0) || !(totalPesewas > 0)) return taxPesewas
  const k = Math.max(0, totalPesewas - Math.min(cardTaxedPesewas, totalPesewas)) / totalPesewas
  return taxPesewas.map(t => Math.round(t * k))
}

/**
 * The same, itemised (#549, D215): what the partner stops sold for, the
 * taxes in them (prices include taxes), what the partners are paid, the
 * money off, Paystack's fee on what came in by Paystack, and the margin.
 */
export function marginOfBooking(lines: Array<{ amountPesewas: number | null, units: number | null, unitNetPesewas: number | null, netPesewas?: number | null, status: string, taxPesewas?: number }>, discountPesewas: number, paystackInPesewas: number, fee = PAYSTACK_FEE_GH) {
  const partner = lines.filter(l => l.unitNetPesewas != null && l.amountPesewas != null && l.units != null && !['cancelled', 'declined'].includes(l.status))
  const soldPesewas = partner.reduce((n, l) => n + l.amountPesewas!, 0)
  const taxesPesewas = partner.reduce((n, l) => n + (l.taxPesewas ?? 0), 0)
  const partnersPesewas = partner.reduce((n, l) => n + lineNetPesewas(l)!, 0)
  const feePesewas = Math.round(paystackInPesewas * fee)
  return { soldPesewas, taxesPesewas, partnersPesewas, discountPesewas, feePesewas, marginPesewas: Math.max(0, soldPesewas - taxesPesewas - partnersPesewas - discountPesewas - feePesewas) }
}

/** A part of a booking's money, the trip's or its in-stay orders': what it costs, what is kept of it, and what of its price Paystack took its fee on */
export interface KeptPart { keptPesewas: number, totalPesewas: number, paystackPesewas: number }

/**
 * What of a price came in one way (Paystack; a gift card taxed at its sale),
 * for the fee and the taxes: what stays of it while the whole price was kept,
 * since a second payment sent back was never part of it; after a part refund,
 * what came in before that, up to the price, as Paystack keeps its fee and
 * only then does "in proportion" mean all of it.
 */
export const countedOf = (part: { keptPesewas: number, totalPesewas: number }, came: { inPesewas: number, staysPesewas: number }): number =>
  part.keptPesewas >= part.totalPesewas ? came.staysPesewas : Math.min(came.inPesewas, part.totalPesewas)

/**
 * The same after a part refund (#845, D367): what the trip's own stops made,
 * after money off and Paystack's fee, counts in proportion to what was kept
 * of the trip, and nothing counts when none of it was. Its in-stay orders the
 * same, by what was kept of them. A loss counts whole, so giving money back
 * never raises a share. `whole` counts each as if none of it went back.
 */
export function marginOfKept(lines: Array<Parameters<typeof marginOfBooking>[0][number] & { inStay?: boolean }>, discountPesewas: number, trip: KeptPart, inStay: KeptPart, rule: PartRefund, fee = PAYSTACK_FEE_GH) {
  const kept = Math.max(0, Math.min(trip.keptPesewas, trip.totalPesewas))
  if (!kept) return { ...marginOfBooking([], 0, 0, fee), keptPesewas: 0, totalPesewas: trip.totalPesewas }
  const own = marginOfBooking(lines.filter(l => !l.inStay), 0, trip.paystackPesewas, fee)
  const orders = marginOfBooking(lines.filter(l => l.inStay), 0, inStay.paystackPesewas, fee)
  const made = own.soldPesewas - own.taxesPesewas - own.partnersPesewas - discountPesewas - own.feePesewas
  const ordersMade = orders.soldPesewas - orders.taxesPesewas - orders.partnersPesewas - orders.feePesewas
  const counts = (pesewas: number, part: KeptPart) => {
    // Orders on a company's credit are in the trip's bill, not here
    if (pesewas <= 0 || part.keptPesewas >= part.totalPesewas) return pesewas
    if (part.keptPesewas <= 0) return 0
    return rule === 'whole' ? pesewas : pesewas * part.keptPesewas / part.totalPesewas
  }
  const [ownCounts, ordersCount] = [counts(made, trip), counts(ordersMade, inStay)]
  return {
    soldPesewas: own.soldPesewas + orders.soldPesewas,
    taxesPesewas: own.taxesPesewas + orders.taxesPesewas,
    partnersPesewas: own.partnersPesewas + orders.partnersPesewas,
    discountPesewas,
    feePesewas: own.feePesewas + orders.feePesewas,
    keptPesewas: kept,
    totalPesewas: trip.totalPesewas,
    // What a part refund took off, so the sum on the Earnings window adds up
    refundedPesewas: Math.round(Math.max(0, made + ordersMade) - Math.max(0, ownCounts + ordersCount)),
    marginPesewas: Math.max(0, Math.round(ownCounts + ordersCount))
  }
}

export interface OfferInput { label: string, amounts: Record<string, number>, minSpend: Record<string, number>, maxUses: number, startsOn: string | null, endsOn: string | null, active: boolean }

const isDay = (d: string | null) => d === null || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)))
const wholeCedis = (n: unknown, max: number) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= max && (n as number) % 100 === 0

export function offerProblem(o: OfferInput, themes: string[]): string | null {
  if (!o.label.trim() || o.label.length > 80) return 'Give the code a name guests see, up to 80 characters.'
  const occasions = Object.keys(o.amounts)
  if (!occasions.length) return 'Give an amount off for at least one occasion.'
  for (const [t, n] of Object.entries(o.amounts)) {
    if (!themes.includes(t)) return `${t} isn't an occasion.`
    if (!wholeCedis(n, 1_000_000)) return 'Each amount off is whole cedis, up to GH₵10,000.'
  }
  for (const [t, n] of Object.entries(o.minSpend)) {
    if (!occasions.includes(t)) return 'A minimum goes with an occasion that has an amount off.'
    if (!wholeCedis(n, 10_000_000)) return 'Each minimum is whole cedis, up to GH₵100,000.'
    if (n <= o.amounts[t]!) return 'A minimum is more than the amount off, so a guest always pays something.'
  }
  if (!Number.isInteger(o.maxUses) || o.maxUses < 0 || o.maxUses > 100_000) return 'Uses: 0 to 100,000.'
  if (!isDay(o.startsOn) || !isDay(o.endsOn)) return 'Dates as YYYY-MM-DD.'
  if (o.startsOn && o.endsOn && o.endsOn < o.startsOn) return 'The last day is on or after the first.'
  return null
}


/** The code a booking keeps for an affiliate link's money off (`AFF` and the link name): no guest can type it, nothing counts its uses */
export const affiliateCodeOf = (slug: string) => `AFF${slug.toUpperCase().replace(/[^A-Z0-9]/g, '')}`.slice(0, 24)

// ---------------------------------------------------------------------------
// Founding guests (#65, D315)
// ---------------------------------------------------------------------------

/** The last night a founding guest can arrive: the first night plus the weeks, less a day */
export const foundingUntil = (f: Pick<FoundingSettings, 'startsOn' | 'weeks'>) => f.startsOn ? plusDays(f.startsOn, f.weeks * 7 - 1) : null

/** `FOUND` and 6 characters easy to read out: about 30 bits, single use, and only while the offer is on */
export function foundingCode(random: Uint8Array): string {
  if (random.length < 6) throw new Error('6 random bytes needed')
  return `FOUND${Array.from(random.slice(0, 6), b => CODE_ALPHABET[b % 32]).join('')}`
}

/** The money off: the percent of what the host's own rooms cost on the trip, rounded down to the pesewa; nothing else on the day */
export const foundingOff = (roomsPesewas: number, percentOff: number) => Math.floor(Math.max(0, roomsPesewas) * percentOff / 100)
