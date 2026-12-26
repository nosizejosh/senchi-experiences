/**
 * What an event may hold (#990, D402), pure so a unit test can prove it:
 * ids, codes, days, amounts and yes or no. The vocabulary below is closed: a
 * key that isn't in it is left out, and a value that isn't its key's kind is
 * left out, so a name, a number, an email or typed words have no way in.
 */

export const ACTIVITY_KINDS = ['booking', 'money', 'partner', 'message', 'product', 'settings', 'team', 'access', 'system'] as const
export type ActivityKind = typeof ACTIVITY_KINDS[number]
export type ActivityLevel = 'tenant' | 'platform'
export type ActivityOutcome = 'success' | 'failure' | 'pending' | 'held'
export type ActivityActorKind = 'user' | 'partner' | 'guest' | 'agent' | 'job' | 'system'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** An id written by Postgres or by us */
export const isActivityId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

const DAY = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)?$/
const TIME = /^[0-2]\d:[0-5]\d$/
/** A booking code, a payment or invoice reference, a payout's code: capitals and digits in parts, SNCH-7KQ2MD-1 */
const REFERENCE = /^[A-Z][A-Z0-9]*(?:-[A-Za-z0-9]+)+$/
/** An address of ours: a product, a setting, a status */
const SLUG = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/
/** Nine digits in a row are somebody's number until proved otherwise (an id was allowed before this) */
const LONG_NUMBER = /\d(?:[ .-]?\d){8,}/

/** The states, outcomes and reasons our own code writes. A word someone typed isn't in it, so it is left out */
const WORDS = new Set([
  // Booking, stop, payment, refund, payout and listing states
  'requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed', 'cancelled', 'refunded', 'expired',
  'held', 'to_price', 'accepted', 'declined', 'pending', 'processed', 'failed', 'success', 'initialized', 'abandoned', 'mismatch',
  'owed', 'sending', 'awaiting_otp', 'otp', 'reversed', 'draft', 'submitted', 'changes', 'asked', 'applied', 'ended', 'active', 'paused', 'archived',
  // What became of a message
  'sent', 'delivered', 'read', 'unclear', 'skipped', 'no_address', 'not_configured', 'not_sent', 'covered',
  // By what, for what
  'email', 'sms', 'whatsapp', 'push', 'mobile_money', 'card', 'bank', 'bank_transfer', 'ussd', 'qr', 'eft', 'apple_pay', 'gift_card', 'manual', 'paystack', 'quote', 'booking', 'full', 'deposit', 'balance', 'share',
  'in_stay_order', 'weather_change', 'equal', 'choices', 'custom', 'new', 'change', 'before', 'after', 'next_day', 'swap', 'airbnb', 'booking_com', 'other',
  'partner', 'staff', 'guest', 'host', 'sys-admin', 'admin', 'agent', 'site', 'owner', 'member', 'user', 'both', 'yes', 'no',
  // Why, when code decided it
  'full_refund', 'late_payment', 'overpaid', 'partner_declined', 'partner_timeout', 'timeout', 'applicant_removed', 'retention', 'request', 'closed', 'too_many',
  'swapped', 'moved', 'booking_ended', 'hold_ran_out', 'day_passed'
])

type FactKind = 'amount' | 'count' | 'word' | 'slug' | 'reference' | 'id' | 'day' | 'time' | 'when' | 'yes'
/** The vocabulary. A new fact is added here, with what it may hold: never `text` */
const FACTS: Record<string, FactKind[]> = {
  // States and times
  from: ['word', 'when'], to: ['word', 'when'], status: ['word'], was: ['word'], result: ['word'], outcome: ['word'], reason: ['word'], why: ['word'],
  // By what way, by whom (never who)
  channel: ['word'], email: ['word'], sms: ['word'], whatsapp: ['word'], via: ['word'], through: ['word'], by: ['word'], kind: ['word'], purpose: ['word'], method: ['word'], how: ['word'], split: ['word'],
  // What it is about
  product: ['slug'], swap: ['slug'], partner: ['slug', 'id'], host: ['slug', 'id'], reference: ['reference'], invoice: ['reference'], booking: ['reference'],
  item: ['id'], line: ['id'], change: ['id'], order: ['id'], check: ['id'], listing: ['id'], group: ['id'], version: ['count', 'day'],
  // Days
  date: ['day'], onDate: ['day'], dueOn: ['day'], validUntil: ['day'], receivedOn: ['day'], sentOn: ['day'], paidOn: ['day'], expiresOn: ['day'], weekOf: ['day'], usableFrom: ['day'], deadline: ['day'],
  // How many
  day: ['count'], daysBefore: ['count'], payer: ['count'], payers: ['count'], skipped: ['count'], unreachable: ['count'], refunds: ['count'], phones: ['count'], stops: ['count'], payouts: ['count'], nights: ['count'], guests: ['count'], items: ['count'], treasures: ['count'], photos: ['count'], days: ['count'],
  // Yes or no
  termsApply: ['yes'], late: ['yes'], onCredit: ['yes'], priceKept: ['yes'], inStay: ['yes'], weatherChange: ['yes'], cancellationCharge: ['yes'], extraNight: ['yes'], paidBack: ['yes'], byHand: ['yes'], active: ['yes'], replaced: ['yes'], document: ['yes']
}
const AMOUNT = /^[a-z][A-Za-z]*Pesewas$/

const TESTS: Record<FactKind, (v: unknown) => boolean> = {
  amount: v => Number.isSafeInteger(v),
  count: v => Number.isInteger(v) && Math.abs(v as number) < 100_000,
  word: v => typeof v === 'string' && WORDS.has(v),
  slug: v => typeof v === 'string' && v.length <= 120 && SLUG.test(v) && !LONG_NUMBER.test(v),
  reference: v => typeof v === 'string' && v.length <= 80 && REFERENCE.test(v) && !LONG_NUMBER.test(v),
  id: isActivityId,
  day: v => typeof v === 'string' && DAY.test(v),
  time: v => typeof v === 'string' && TIME.test(v),
  when: v => typeof v === 'string' && (DAY.test(v) || TIME.test(v)),
  yes: v => typeof v === 'boolean'
}

/** The facts that may be kept, and the names of those left out (never their values) */
export function activityFacts(given: Record<string, unknown> | null | undefined): { facts: Record<string, string | number | boolean> | null, left: string[] } {
  const facts: Record<string, string | number | boolean> = {}
  const left: string[] = []
  for (const [k, v] of Object.entries(given ?? {})) {
    if (v == null) continue
    const kinds: FactKind[] = AMOUNT.test(k) ? ['amount'] : Object.hasOwn(FACTS, k) ? FACTS[k]! : []
    if (kinds.some(t => TESTS[t](v))) facts[k] = v as string | number | boolean
    else left.push(k)
  }
  return { facts: Object.keys(facts).length ? facts : null, left }
}

/** A field's name in code: guestPricePesewas, quote_note, holdMinutes */
const FIELD = /^[a-z][A-Za-z0-9_.]{0,60}$/
/** What a changed field may show: numbers, yes or no, days, times and our own words. Anything else says only that it changed */
const showable = (v: unknown) => v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || TESTS.word(v) || TESTS.when(v)
/** A field about a person never shows its values, whatever they look like: a phone kept as a number is still a phone */
const PERSONAL = /name|phone|mobile|email|contact|address|birth|\bid_?number|passport|tin\b|tax_?id|account|note|word|message|comment|body|flight|token|secret|code$/i

export function activityChange(given: Array<{ field: string, before?: unknown, after?: unknown }> | null | undefined) {
  const out = (given ?? []).filter(c => FIELD.test(c.field)).map((c) => {
    if (PERSONAL.test(c.field) || !showable(c.before ?? null) || !showable(c.after ?? null)) return { field: c.field, kept: false as const }
    return { field: c.field, before: (c.before ?? null) as string | number | boolean | null, after: (c.after ?? null) as string | number | boolean | null }
  })
  return out.length ? out : null
}

/** Subjects whose id is made from a contact, however it is hashed: the event keeps the type alone */
const NO_ID = new Set(['email', 'contact', 'guest', 'cache_key', 'message'])
/** One host's own rules: rules.host-bookings@<organisation id> */
const HOST_RULES = /^(rules\.[a-z_-]+)@([0-9a-f-]{36})$/i

export function activitySubject(type: string | null | undefined, id: string | null | undefined): { type: string | null, id: string | null, organizationId?: string } {
  const t = type && SLUG.test(type) ? type : null
  if (!t || !id || NO_ID.has(t)) return { type: t, id: null }
  const own = HOST_RULES.exec(id)
  if (own && isActivityId(own[2])) return { type: t, id: own[1]!, organizationId: own[2]!.toLowerCase() }
  return { type: t, id: TESTS.id(id) || TESTS.reference(id) || TESTS.slug(id) || TESTS.day(id) ? id : null }
}

/** `booking.confirmed`, `partner.ask_told`; Better-Auth's own addresses become words: /sign-in/email → auth.sign-in.email */
export function activityAction(action: string): string {
  if (action.length <= 80 && SLUG.test(action)) return action
  if (action.startsWith('/')) return ['auth', ...action.split('/').filter(p => /^[a-z]+(?:-[a-z]+)*$/.test(p) && p.length <= 30)].join('.')
  return 'other'
}

/** Which filter an event is under. The action says it best; the starter's category is the fallback */
export function activityKind(action: string, category?: string): ActivityKind {
  if (/^guest\.|\.chat_read$|\.conversation_read$|\.questions_read$|\.exported?$|\.contact_opened$/.test(action)) return 'access'
  if (/^(?:payment|payout|payee|gift_card|split|affiliate|host_charge|invoice)\.|^booking\.(?:transfer_|payment_|refund|split|paid$|share_|on_credit)|^referral\.rewarded|^brand\.invoice_|^payout_|^partner_payout$|^refund_requested$/.test(action)) return 'money'
  if (/^(?:partner|partner_check|listing)\.|^schedule\.partner_|^booking\.(?:line_|move_|weather_change_(?:accepted|declined))/.test(action)) return 'partner'
  if (/^booking\.(?:message_sent|payers_reminded)$|^push_|^whatsapp\./.test(action)) return 'message'
  const by: Record<string, ActivityKind> = { booking: 'booking', payment: 'money', messages: 'message', email: 'message', catalogue: 'product', settings: 'settings', organization: 'team', user: 'team', user_admin: 'team', auth: 'team', guest_data: 'access' }
  return by[category ?? ''] ?? 'system'
}

/** Kept from the tenant even on its own booking or organisation: 82Brands' own checks and tools */
const PLATFORM_ONLY = /^(?:payment\.(?:reconciliation|notice_mismatch)|split\.|testlab\.|redis_|suggestions\.|concierge\.|help\.|taxes\.|host_charge\.)/
export const activityPlatformOnly = (action: string) => PLATFORM_ONLY.test(action)

/** What a supplying partner may see of a host's events: what it was asked, what it answered, its own days, listings and payouts */
const PARTNER_SEES = /^(?:partner\.(?:ask_told|move_told|change_told)|booking\.(?:line_(?:accepted|declined|timed_out)|move_(?:asked|accepted|declined)|weather_change_(?:asked|accepted|declined|ended))|schedule\.[a-z_.]+|listing\.[a-z_]+|payout\.[a-z_]+)$/
export const activityPartnerSees = (action: string) => PARTNER_SEES.test(action)

/** On a row a partner can read there is no money but its own payout's (D402): the host's prices and margin never travel with it */
export function factsForPartner(action: string, facts: Record<string, string | number | boolean> | null) {
  if (!facts || action.startsWith('payout.')) return facts
  const kept = Object.fromEntries(Object.entries(facts).filter(([k]) => !AMOUNT.test(k)))
  return Object.keys(kept).length ? kept : null
}
