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
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/
const TIME = /^[0-2]\d:[0-5]\d$/
/** A booking's code. Two words with a dash can look like one, so `trace()` keeps it only for a booking that is there */
const BOOKING_CODE = /^[A-Z]{2,6}-[A-HJ-NP-Z2-9]{6}$/
/**
 * The references our own code makes, each by its shape, so a bank reference
 * staff typed (GCB transfer 12) isn't one: a payment (SNCH-7KQ2MD-1, -P2-1, -1-GC),
 * a gift card's purchase, a payout and its transfer, an invoice, a brand invoice.
 */
const PAYMENT = /^[A-Z]{2,6}-[A-HJ-NP-Z2-9]{6}(?:-P\d{1,3})?-\d{1,4}(?:-GC)?$/
/** Words can have a payment's shape too (TRIP-MENSAH-2027): `trace()` keeps one only when a payment has it */
export const looksLikePayment = (v: unknown): v is string => typeof v === 'string' && PAYMENT.test(v)
const REFERENCES = [
  PAYMENT,
  /^GC-[0-9A-F]{8}-\d{1,4}$/,
  /^PO-\d{8}-\d{2,4}$/,
  /^snch_po_[a-z0-9_-]{1,60}$/,
  /^(?:INV|BRD|SPN)-\d{4}-\d{4,6}$/,
  // Paystack's own code for a transfer
  /^TRF_[a-z0-9]{8,30}$/i
]
/** An address of ours: a product, a setting, a status */
const SLUG = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/
/** Nine digits in a row are somebody's number until proved otherwise (an id was allowed before this) */
const LONG_NUMBER = /\d(?:[ .-]?\d){8,}/

/** The states, outcomes and reasons our own code writes. A word someone typed isn't in it, so it is left out */
const WORDS = new Set([
  // Kinds of partner (layers/catalogue/shared/utils/partnerTypes.ts)
  'cruise', 'restaurant', 'resort', 'lodge', 'driver', 'cook', 'photographer', 'banner', 'food_trays', 'laundry', 'other',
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
  // Scouts: where a prospect stands, and what came of a visit (#1102)
  'talking', 'agreed', 'met', 'away', 'scout',
  // What a scout's photo is of (#1103)
  'photo', 'licence', 'insurance',
  // A car's other paper (#1118): CAR_PAPERS, layers/catalogue/shared/utils/fleet.ts
  'roadworthy',
  // Why a scout's fee was taken back (#1107)
  'false_details', 'never_agreed',
  // Why an agreement ended, or wasn't signed (#1105)
  'office', 'our_number', 'replaced', 'changed', 'signed',
  // Why, when code decided it
  'full_refund', 'late_payment', 'overpaid', 'partner_declined', 'partner_timeout', 'timeout', 'applicant_removed', 'retention', 'request', 'closed', 'too_many', 'cut_off',
  'swapped', 'moved', 'booking_ended', 'hold_ran_out', 'day_passed', 'day_started', 'unpaid', 'found', 'none',
  // What becomes of someone reported in People around (#982)
  'back', 'off',
  // Who can join a shared plan (#1130)
  'link', 'ask',
  // What code did, or why, that was a sentence in the old log (#1037)
  'organiser', 'stay_moved', 'booking_page', 'transfer_paid_back', 'transfer_reversed', 'in_stay_off', 'in_stay_on_credit', 'refund', 'quote_ran_out', 'shares_unpaid', 'all_said_yes', 'nothing_to_charge', 'guest_forgotten',
  // How long an event is kept (#1035)
  'money', 'access', 'rest',
  // What a lead in 82Brands' pipeline is, and how far it has come (#1095)
  'company', 'institution', 'organiser', 'sponsor', 'approached', 'talking', 'won', 'lost',
  // What the sales desk drafts (#1096)
  'approach', 'follow_up',
  // What is in the content queue, and how far it has come (#1101)
  'post', 'kit', 'writing', 'written', 'ready',
  // An AI desk: its switch, why the gateway refused a call or a tool (layers/concierge/shared/utils/aiDesks.ts, #1093), and a task it left on purpose (#1200)
  'drafted', 'on', 'switched_off', 'no_key', 'not_tested', 'over_cap', 'not_its_prompt', 'not_its_tool', 'needs_approval', 'outside_with_tools', 'no_photos', 'photos_off', 'photo_limits', 'not_a_photo', 'photo_in_question',
  // Why a desk outside the app was refused (#1092)
  'bad_arguments', 'no_such_tool',
  // Who finds places and roads (#1270)
  'builtin', 'osm', 'mapbox', 'google',
  // The atlas: how far an experience has come, who told us, and what made two entries one (#1109)
  'heard', 'located', 'verified', 'tried', 'bookable', 'tip', 'lead', 'office', 'catalogue', 'phone', 'name', 'person',
  // Our answer to a spotter's tip, and what one earned (#1110)
  'duplicate', 'wrong', 'own', 'live', 'booked',
  // Why a scout took a starter place off (#1306)
  'not_there', 'have_it',
  // Why a lead for the atlas was turned down (#1111)
  'not_for_us',
  // Which check a scout's pack was sent back from (#1106); `passed` is below
  'call', 'test',
  // What became of a rule's task (#1089): RUN_STATUSES in server/database/schema/rules.ts
  'open', 'waiting', 'acting', 'done', 'passed', 'nothing', 'undone',
  // …and of what waited for a yes (#1090): APPROVAL_STATUSES beside it
  'doing', 'approved', 'unsure', 'withdrawn',
  // Why a measure over its limit has no number (WHY_NOT in layers/rules/shared/measures/sums.ts)
  'refunds_over_sales',
  // What whoever is on duty was called about, and how they took it (#1112)
  'stop_unconfirmed', 'driver_missing', 'incident', 'driver', 'page',
  // What a scout reported, and how urgent it was (#1108): REPORT_KINDS, REPORT_URGENCY
  'safety', 'now', 'today', 'later',
  // What a hunt with too few players does (#1114)
  'move', 'refund',
  // What went wrong on a trip, and whose doing it was (#1113): INCIDENT_KINDS, INCIDENT_FAULTS
  'medical', 'partner_no_show', 'vehicle_breakdown', 'weather', 'late_guest', 'complaint', 'partner', 'us', 'guest', 'nobody',
  // The organiser's place on a day or after a change with less in it for us (#1334)
  'no_longer_fits',
  // What needed a person (server/database/schema/alerts.ts)
  'notice_mismatch', 'payment_mismatch', 'refund_not_started', 'refund_failed', 'payment_refunded', 'payout_problem', 'notice_failed', 'reconciliation_problem', 'reconciliation_failed'
])

type FactKind = 'last4' | 'amount' | 'count' | 'word' | 'slug' | 'reference' | 'code' | 'id' | 'day' | 'month' | 'time' | 'when' | 'yes'
/** The vocabulary. A new fact is added here, with what it may hold: never `text` */
const FACTS: Record<string, FactKind[]> = {
  // States and times
  from: ['word', 'when'], to: ['word', 'when'], status: ['word'], was: ['word'], result: ['word'], outcome: ['word'], reason: ['word'], why: ['word'],
  // By what way, by whom (never who)
  channel: ['word'], email: ['word'], sms: ['word'], whatsapp: ['word'], via: ['word'], through: ['word'], by: ['word'], kind: ['word'], when: ['word'], purpose: ['word'], method: ['word'], how: ['word'], split: ['word'], keptAs: ['word'], reward: ['word'],
  // What it is about
  product: ['slug'], swap: ['slug'], partner: ['id'], host: ['id'], reference: ['reference'], invoice: ['reference'], booking: ['code'],
  // A person in the team, by id; their role
  person: ['id'], role: ['word'], roleBefore: ['word'],
  item: ['id'], line: ['id'], change: ['id', 'word'], order: ['id'], check: ['id'], listing: ['id'], group: ['id'], photo: ['id'], member: ['id'], card: ['last4'], tester: ['id'], affiliate: ['id'], version: ['count', 'day'],
  // An AI desk's call (#1093, D435): the desk, its instructions and their version, the model, a tool of ours, how many times the model was asked
  desk: ['slug'], prompt: ['slug'], promptVersion: ['count'], model: ['slug'], tool: ['slug'], calls: ['count'],
  // A rule's playbook and why it ran (#1089, D449): the rule and its measure by name, the number and the limit it was over, in the measure's own unit
  rule: ['slug'], playbook: ['slug'], measure: ['slug'], level: ['count'], value: ['amount'], limit: ['amount'],
  // A trip-day incident: its step by its short name (#1113)
  incident: ['id'], step: ['slug'], minutes: ['count'],
  // How urgent a scout's report was (#1108)
  urgency: ['word'],
  // An ad campaign as it was logged, by its id (#1097)
  campaign: ['id'],
  // A scout's prospect: its area, and what it offers (#1102)
  area: ['id'], category: ['slug'], metres: ['count'],
  // A partner's agreement signed on a phone, and the one in Catalogue it is (#1105)
  agreement: ['id'], partnership: ['id'], kept: ['yes'],
  // An atlas entry: who told us, and the one it was merged into (#1109)
  source: ['word'], into: ['id'],
  // A starter place, or one of ours: what it is for, whether ours came from one, and how the open data came in and went (#1306)
  use: ['slug'], starter: ['yes'], pages: ['count'], passed: ['count'], dropped: ['count'], left: ['count'],
  // Days
  date: ['day'], onDate: ['day'], dueOn: ['day'], validUntil: ['day'], receivedOn: ['day'], sentOn: ['day'], paidOn: ['day'], expiresOn: ['day'], weekOf: ['day'], usableFrom: ['day'], deadline: ['day'], cutoff: ['day'], month: ['month'],
  // How many
  people: ['count'], percent: ['count'],
  day: ['count'], daysBefore: ['count'], payer: ['count'], payers: ['count'], skipped: ['count'], unreachable: ['count'], refunds: ['count'], phones: ['count'], stops: ['count'], payouts: ['count'], nights: ['count'], guests: ['count'], bookings: ['count'], incidents: ['count'], items: ['count'], itemsBefore: ['count'], treasures: ['count'], photos: ['count'], days: ['count'],
  signups: ['count'], plans: ['count'], surprises: ['count'], testers: ['count'], teams: ['count'], made: ['count'], files: ['count'], accounts: ['count'], albums: ['count'], chats: ['count'], refused: ['count'], added: ['count'], updated: ['count'], retired: ['count'], issueNumber: ['count'], leads: ['count'],
  sent: ['count'], held: ['count'], failed: ['count'], gone: ['count'],
  // A hunt by the ticket, and a sponsor's counts (#1114): how many, never who
  players: ['count'], least: ['count'], most: ['count'], finishers: ['count'],
  // Yes or no
  termsApply: ['yes'], late: ['yes'], onCredit: ['yes'], priceKept: ['yes'], inStay: ['yes'], weatherChange: ['yes'], cancellationCharge: ['yes'], extraNight: ['yes'], paidBack: ['yes'], byHand: ['yes'], active: ['yes'], replaced: ['yes'], document: ['yes'], staff: ['yes']
}
const AMOUNT = /^[a-z][A-Za-z]*Pesewas$/

const TESTS: Record<FactKind, (v: unknown) => boolean> = {
  last4: v => typeof v === 'string' && /^\*{4}[A-Z0-9]{4}$/.test(v),
  amount: v => Number.isSafeInteger(v),
  count: v => Number.isInteger(v) && Math.abs(v as number) < 100_000,
  word: v => typeof v === 'string' && WORDS.has(v),
  slug: v => typeof v === 'string' && v.length <= 120 && SLUG.test(v) && !LONG_NUMBER.test(v),
  reference: v => typeof v === 'string' && REFERENCES.some(r => r.test(v)),
  code: v => typeof v === 'string' && BOOKING_CODE.test(v),
  id: isActivityId,
  day: v => typeof v === 'string' && DAY.test(v),
  month: v => typeof v === 'string' && MONTH.test(v),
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
    else {
      left.push(k)
      // "failed: what the provider said": that it failed is a fact, the rest is words
      if (kinds.includes('word') && typeof v === 'string' && v.startsWith('failed: ')) facts[k] = 'failed'
    }
  }
  return { facts: Object.keys(facts).length ? facts : null, left }
}

/** A field's name in code: guestPricePesewas, quote_note, holdMinutes */
const FIELD = /^[a-z][A-Za-z0-9_.]{0,60}$/
/** A limit for each of something about people is a number, not one of them: holdsPerContact */
const A_LIMIT = /^[a-z]+Per[A-Z][A-Za-z]*$/
/** What a changed field may show: numbers, yes or no, days, times, ids and our own words. Anything else says only that it changed */
const showable = (v: unknown) => v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || TESTS.word(v) || TESTS.when(v) || TESTS.id(v)
/** A field about a person never shows its values, whatever they look like: a phone kept as a number is still a phone */
const PERSONAL = /name|phone|mobile|email|contact|address|birth|\bid_?number|passport|tin\b|tax_?id|account|note|word|message|comment|body|flight|token|secret|code$/i

export function activityChange(given: Array<{ field: string, before?: unknown, after?: unknown }> | null | undefined) {
  const out = (given ?? []).filter(c => FIELD.test(c.field)).map((c) => {
    // Named alone: that it changed is all there is to say
    if (!('before' in c) && !('after' in c)) return { field: c.field, kept: false as const }
    if ((PERSONAL.test(c.field) && !A_LIMIT.test(c.field)) || !showable(c.before ?? null) || !showable(c.after ?? null)) return { field: c.field, kept: false as const }
    return { field: c.field, before: (c.before ?? null) as string | number | boolean | null, after: (c.after ?? null) as string | number | boolean | null }
  })
  return out.length ? out : null
}

/** A value as text, whatever order its keys come in: Postgres gives jsonb's back in its own */
const inOrder = (v: unknown): string => JSON.stringify(v ?? null, (_k, x) => x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof Date) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x)

/** What a save changed, field by field, for `trace()`'s `change`: only the fields asked for, and only those that differ */
export const fieldsChanged = (before: Record<string, unknown>, after: Record<string, unknown>, fields: string[]) =>
  [...new Set(fields)].filter(f => f in before && inOrder(before[f]) !== inOrder(after[f])).map(field => ({ field, before: before[field], after: after[field] }))

/** Subjects whose id is made from a contact, however it is hashed: the event keeps the type alone */
const NO_ID = new Set(['email', 'contact', 'guest', 'cache_key', 'message'])
/** Subjects known by an address of ours. Any other is an id or one of our references: a flat's label, an affiliate's and a business's own name are addresses too, and can be a person's */
const BY_SLUG = new Set(['product', 'theme', 'platform_setting', 'job', 'organization', 'ai_desk'])
/** A business's address may start with a digit (4syte-lodge). It is only looked up: the event keeps the id */
const ORG_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** One host's own rules: rules.host-bookings@<organisation id> */
const HOST_RULES = /^(rules\.[a-z_-]+)@([0-9a-f-]{36})$/i

export function activitySubject(type: string | null | undefined, id: string | null | undefined): { type: string | null, id: string | null, organizationId?: string } {
  const t = type && SLUG.test(type) ? type : null
  if (!t || !id || NO_ID.has(t)) return { type: t, id: null }
  const own = HOST_RULES.exec(id)
  if (own && isActivityId(own[2])) return { type: t, id: own[1]!, organizationId: own[2]!.toLowerCase() }
  return { type: t, id: TESTS.id(id) || TESTS.reference(id) || TESTS.day(id) || (t === 'booking' && TESTS.code(id)) || (BY_SLUG.has(t) && TESTS.slug(id)) || (t === 'organization' && id.length <= 80 && ORG_SLUG.test(id) && !LONG_NUMBER.test(id)) ? id : null }
}

/** `booking.confirmed`, `partner.ask_told`; Better-Auth's own addresses become words: /sign-in/email → auth.sign-in.email */
export function activityAction(action: string): string {
  if (action.length <= 80 && SLUG.test(action)) return action
  if (action.startsWith('/')) return ['auth', ...action.split('/').filter(p => /^[a-z]+(?:-[a-z]+)*$/.test(p) && p.length <= 30)].join('.')
  return 'other'
}

/** The filter of an action that no rule of `activityKind()` names, by the part before its first dot */
const KIND_OF: Record<string, ActivityKind> = {
  booking: 'booking', company: 'booking', referral: 'booking', rating: 'booking',
  product: 'product', vehicle: 'product', ride: 'product', schedule: 'product', trail: 'product', hunt_ticket: 'product', sponsor: 'product', clash: 'product', channel: 'product', in_stay: 'product', theme: 'product', content: 'product',
  fleet: 'settings', tripdays: 'booking', incident: 'booking', rules: 'settings', risk: 'settings', corrective: 'settings', codes: 'settings', promo: 'settings', founding: 'settings', concierge: 'settings', taxes: 'settings',
  auth: 'team', brand: 'team', organiser: 'team', org: 'team', profile: 'team', user: 'team', application: 'team', created_by_platform: 'team', host_requested: 'team', kind_changed: 'team', change_email: 'team',
  come_back: 'message', reset_password: 'message', verification: 'message', change_email_link: 'message', change_email_notice: 'message', in_stay_order_late: 'message'
}

/** Which filter an event is under: its action says it, whoever writes it (#1037). A message to a guest is named by its kind alone, so its two senders say `message` */
export function activityKind(action: string): ActivityKind {
  if (/^guest\.|\.chat_read$|\.conversation_read$|\.questions_read$|\.numbers_read$|\.export(?:ed)?$|\.contact_opened$|^agreement\.read$|^file\.opened$|^memory\.photo_opened$/.test(action)) return 'access'
  if (action.startsWith('team.')) return 'team'
  if (/^(?:payment|payout|payee|gift_card|split|affiliate|scout_pay|host_charge|invoice)\.|^sponsor\.(?:paid$|invoice_|billing_)|^ride\.car_agreed$|^booking\.(?:transfer_|payment_|refund|split|paid$|share_|charge_shares|on_credit|in_stay_on_credit|in_stay_cancelled|cancelled$|price_adjusted|organiser_reward$)|^company\.credit_|^referral\.rewarded|^tip\.(?:earned|reward_)|^brand\.invoice_|^payout_|^partner_payout$|^refund_requested$/.test(action)) return 'money'
  if (/^(?:partner|partner_check|listing|prospect|agreement|field_area|field_report|check_in|atlas|guide|tip|starter|place)\.|^schedule\.(?:partner_|host_told)|^booking\.(?:line_|move_|weather_change_(?:accepted|declined))/.test(action)) return 'partner'
  if (/^booking\.(?:message_sent|payers_reminded)$|^push_|^whatsapp\./.test(action)) return 'message'
  return KIND_OF[action.split('.')[0]!] ?? 'system'
}

/** Keys whose value is often typed, or a provider's own words: one of our words is a fact, anything else is kept beside the event (`trace()`) */
const BESIDE = { about: ['stop', 'company', 'product', 'label'], reason: ['reason', 'why', 'note'], error: ['error', 'failure', 'result', 'email', 'sms', 'whatsapp'] } as const
/** Runs of digits that are ours: ids, references and days */
const OURS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b(?:INV|BRD|SPN)-\d{4}-\d{4,6}\b|\bPO-\d{8}-\d{2,4}\b|\bGC-[0-9A-F]{8}-\d{1,4}\b|\b[A-Z]{2,6}-[A-HJ-NP-Z2-9]{6}(?:-P?\d{1,4}){0,2}\b|\b20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?![\d-])(?:[T ]\d{2}:\d{2}(?::\d{2})?)?|\b\d{1,2}\/\d{1,2}\/20\d{2}\b/g
/** Nine digits or more, however someone spaced them, are a phone */
const PHONE = /\+?\(?\d(?:[\s()./-]{0,3}\d){8,}/g

/** Words with every email address and phone number taken out, whoever typed them */
export function withoutContacts(text: string): string {
  const said = text.replace(/\S+@\S+/g, '[email]')
  const ours = [...said.matchAll(OURS)].map(m => m[0])
  return said.split(OURS).map((part, i) => part.replace(PHONE, '[number]') + (ours[i] ?? '')).join('')
}

/** The words that go beside an event: those given as words, else those given as facts that no fact may hold */
export function wordsBeside(words: { about?: string | null, reason?: string | null, error?: string | null } | undefined, facts: Record<string, unknown> | null | undefined, left: string[]) {
  const of = (k: keyof typeof BESIDE) => {
    const said = words?.[k] ?? BESIDE[k].filter(f => left.includes(f)).map(f => facts?.[f]).find(v => typeof v === 'string')
    return typeof said === 'string' ? withoutContacts(said).trim().slice(0, MOST_WORDS) || null : null
  }
  return { about: of('about'), reason: of('reason'), error: of('error') }
}
/** More than any box for a reason takes */
const MOST_WORDS = 500

/** What the old audit log kept of an entry, without the words someone typed (forgetting a guest, D427). Null: nothing to take out */
export function withoutTyped(details: string | null): string | null {
  let d: unknown
  try { d = JSON.parse(details ?? '') } catch { return null }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null
  const { left } = activityFacts(d as Record<string, unknown>)
  const typed = left.filter(k => ([...BESIDE.about, ...BESIDE.reason, ...BESIDE.error] as string[]).includes(k))
  return typed.length ? JSON.stringify(Object.fromEntries(Object.entries(d).filter(([k]) => !typed.includes(k)))) : null
}

/** Kept from the tenant even on its own booking or organisation: 82Brands' own checks and tools */
const PLATFORM_ONLY = /^(?:payment\.(?:reconciliation|notice_mismatch)|split\.|testlab\.|redis_|suggestions\.|concierge\.|help\.|ai\.|taxes\.|host_charge\.|scout_pay\.|agreement\.|pipeline\.|atlas\.|guide\.|tip\.|starter\.|ops\.|content\.|memory\.)/
export const activityPlatformOnly = (action: string) => PLATFORM_ONLY.test(action)

/** What a supplying partner may see of a host's events: what it was asked, what it answered, its own days, listings and payouts */
const PARTNER_SEES = /^(?:partner\.(?:ask_told|move_told|change_told|booking_off|booking_moved|in_stay_told|in_stay_moved|in_stay_off)|booking\.(?:contact_opened|line_(?:accepted|declined|timed_out)|move_(?:asked|accepted|declined)|weather_change_(?:asked|accepted|declined|ended))|schedule\.[a-z_.]+|listing\.[a-z_]+|payout\.[a-z_]+)$/
export const activityPartnerSees = (action: string) => PARTNER_SEES.test(action)

/** On a row a partner can read there is no money but its own payout's (D402): the host's prices and margin never travel with it, in a fact or in a change */
export const changeForPartner = <T extends { field: string }>(action: string, change: T[] | null) => {
  const kept = action.startsWith('payout.') ? change : change?.filter(c => !AMOUNT.test(c.field))
  return kept?.length ? kept : null
}
export function factsForPartner(action: string, facts: Record<string, string | number | boolean> | null) {
  if (!facts || action.startsWith('payout.')) return facts
  // `swap` names what a stop was changed for, which can be another partner's
  const kept = Object.fromEntries(Object.entries(facts).filter(([k]) => !AMOUNT.test(k) && k !== 'swap'))
  return Object.keys(kept).length ? kept : null
}
