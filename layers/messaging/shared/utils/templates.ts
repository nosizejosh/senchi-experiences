/**
 * WhatsApp's templates (#43, D299): the words Meta approves once, with
 * {{1}}, {{2}}… filled in when each is sent. The one place they are written:
 * System → Reminders shows and submits them, and docs/code/58-whatsapp.md
 * lists them (a unit test keeps the list in step). To change a sent
 * template's words, give it a new name here and submit it again: Meta
 * approves words, not ideas. A body never starts or ends with a value, and a
 * value is one line (Meta's rules). Meta also refuses a body with too many values
 * for its words: keep at least twice as many words as values, and one more.
 *
 * `{{name}}` is the platform's name (D355). It goes to Meta as a value like the
 * others, so a rename needs nothing approved again; callers don't pass it.
 */
import type { WhatsAppTemplate } from '../../../../server/utils/whatsapp'
// With its ending, so that plain node (scripts/whatsapp-check.mjs, #1378) can load this file
import { siteBrand } from '../../../themes/shared/utils/siteBrand.ts'

export interface TemplateDefinition {
  to: 'guest' | 'partner' | 'team'
  /** Meta's kind: `UTILITY` unless said. `AUTHENTICATION` has Meta's own words and a button that copies the code */
  category?: 'MARKETING' | 'AUTHENTICATION'
  /** When it goes */
  when: string
  body: string
  /** An example of each value, in order, as Meta asks for */
  examples: string[]
  /** A button that opens the site: its label, the address before the value, and an example value */
  link?: { text: string, path: string, example: string }
  /** No use late: Meta is told to drop it after an hour */
  urgent?: boolean
  /** Quick replies, before the link */
  replies?: string[]
}

/** How long a shared plan's code works (D161) */
export const CODE_MINUTES = 10

const BOOKING_LINK = { text: 'Open my booking', path: '/booking/', example: 'SNCH-7KQ2MD?token=abc.def' }
const PARTNER_LINK = { text: 'Open my bookings', path: '/admin/', example: 'dodi-world/partner' }

export const WHATSAPP_TEMPLATES = {
  payment_receipt: {
    to: 'guest',
    when: 'A payment is verified with Paystack',
    body: 'Your {{name}} payment is in: {{1}} for your booking {{2}}, with payment reference {{3}}. {{4}} It was sold by {{5}}. Thank you.',
    examples: ['GH₵600.00', 'SNCH-7KQ2MD', 'SNCH-7KQ2MD-1', 'Paid GH₵600.00 of GH₵2,000.00. GH₵1,400.00 due by 14 Feb 2027.', '82Brands'],
    link: BOOKING_LINK
  },
  refund_receipt: {
    to: 'guest',
    when: 'A refund is processed',
    body: 'Your {{name}} refund is on its way: {{1}} for booking {{2}}, to the account that paid {{3}}. It can take a few working days to arrive.',
    examples: ['GH₵600.00', 'SNCH-7KQ2MD', 'SNCH-7KQ2MD-1'],
    link: BOOKING_LINK
  },
  split_reminder: {
    to: 'guest',
    when: 'A share of a split booking is waiting, or an organiser taps Remind',
    body: 'Your share for the group\'s {{name}} trip on {{1}} is {{2}}, to pay by {{3}}. {{4}} Pay it on the group\'s page, by mobile money or card.',
    examples: ['Sat 13 Feb 2027', 'GH₵350.00', '18:00 on 10 Feb 2027', 'If a share is missing then, the places go and everyone who paid is refunded.'],
    link: { text: 'Open the group\'s page', path: '/g/', example: 'K7QM2D' }
  },
  weather_update: {
    to: 'guest',
    when: 'The forecast crosses a stop\'s line, a partner answers a move, or a weather change takes a step',
    body: 'News about the weather and your {{name}} booking {{1}}: {{2}} The details, and what you can do, are on your booking page.',
    examples: ['SNCH-7KQ2MD', 'heavy rain forecast for the lake cruise, Sat 13 Feb 14:00. Move to 10:00?'],
    link: BOOKING_LINK
  },
  booking_received: {
    to: 'guest',
    when: 'A quote is asked for, or a paid booking waits for a partner\'s yes',
    body: 'We have your {{name}} booking {{1}}: {{2}} on {{3}}, for {{4}}. {{5}} We\'ll write again as soon as it is settled.',
    examples: ['SNCH-7KQ2MD', 'Lake day-out', 'Sat 13 Feb 2027', '4 people', 'Your payment is in, and a partner is confirming your day.'],
    link: BOOKING_LINK
  },
  booking_confirmed: {
    to: 'guest',
    when: 'A booking is confirmed',
    body: 'You\'re booked with {{name}}: {{1}} on {{2}}, for {{3}}. {{4}} Your booking is {{5}}, and its page has the plan and directions.',
    examples: ['Lake day-out', 'Sat 13 Feb 2027', '4 people', 'Meet at 09:45 at the Dodi World jetty.', 'SNCH-7KQ2MD'],
    link: BOOKING_LINK
  },
  booking_cancelled: {
    to: 'guest',
    when: 'A partner said no, or didn\'t answer in time',
    body: 'I\'m sorry: your {{name}} booking {{1}}, {{2}} on {{3}}, can\'t go ahead, because a partner couldn\'t confirm it. Everything you paid is being refunded. You can plan another day whenever you like.',
    examples: ['SNCH-7KQ2MD', 'Lake day-out', 'Sat 13 Feb 2027'],
    link: BOOKING_LINK
  },
  quote_ready: {
    to: 'guest',
    when: 'Staff send a quote',
    body: 'Your {{name}} quote for {{1}} on {{2}}, for {{3}}, is {{4}}. {{5}} Every stop and its price is on your booking page.',
    examples: ['Team day-out', 'Fri 19 Feb 2027', '18 people', 'GH₵9,000.00', 'To book it, pay GH₵4,500.00 by 5 Feb 2027.'],
    link: { ...BOOKING_LINK, text: 'Open my quote' }
  },
  booking_details: {
    to: 'guest',
    when: 'Staff send a booking again',
    body: 'Here is your {{name}} booking {{1}}: {{2}} on {{3}}, for {{4}}. {{5}} The plan and everything else are on your booking page.',
    examples: ['SNCH-7KQ2MD', 'Lake day-out', 'Sat 13 Feb 2027', '4 people', 'Paid in full.'],
    link: BOOKING_LINK
  },
  balance_due: {
    to: 'guest',
    when: 'Before a balance is due (3 days by default), and on the day',
    body: 'The rest of your {{name}} booking {{1}}, {{2}}, is due {{3}}. Pay it on your booking page, by mobile money or card, to keep your day.',
    examples: ['SNCH-7KQ2MD', 'GH₵1,400.00', 'by Sat 6 Feb 2027'],
    link: BOOKING_LINK
  },
  trip_reminder: {
    to: 'guest',
    when: 'Twice before a trip: 7 and 2 days by default',
    body: 'Your {{name}} trip is coming up: {{1}} on {{2}}. {{3}} Your booking is {{4}}, and its page has the plan, directions and the weather.',
    examples: ['Lake day-out', 'Sat 13 Feb 2027', 'Meet at 09:45 at the Dodi World jetty.', 'SNCH-7KQ2MD'],
    link: BOOKING_LINK
  },
  trip_today: {
    to: 'guest',
    urgent: true,
    when: 'The morning of the trip, with the driver\'s number when there is a pick-up',
    body: 'Today is the day: {{1}}. {{2}} Your {{name}} booking is {{3}}: follow the day on its page.',
    examples: ['Lake day-out', 'Pick-up at 07:00 with Volta Cabs, +233 20 000 0000.', 'SNCH-7KQ2MD'],
    link: BOOKING_LINK
  },
  review_request: {
    to: 'guest',
    when: 'After a trip: the day after by default, never after a funeral',
    body: 'Thank you for travelling with {{name}} on {{1}}. How was it? Rate each stop on your booking page, or reply here with a few words, good or bad: a person reads every one.',
    examples: ['Sat 13 Feb 2027'],
    link: { ...BOOKING_LINK, text: 'Rate my trip' }
  },
  occasion_open: {
    to: 'guest',
    category: 'MARKETING',
    when: 'An occasion someone asked to hear about can be booked',
    body: 'You asked {{name}} to tell you: {{1}} is open to book. Pick your day and see the price at once. This is the only message we\'ll send you about it.',
    examples: ['Lake day-out'],
    link: { text: 'See it and pick a day', path: '/', example: 'lake-day-out' }
  },
  come_back_anniversary: {
    to: 'guest',
    category: 'MARKETING',
    when: 'After an anniversary or birthday trip, 12 months by default, to a guest who agreed to offers; its playbook is off to start (R11)',
    body: 'You celebrated with {{name}} on {{1}}, and the day comes round again. To plan the next one, pick a date and see the price at once. You said yes to our offers: reply STOP and we stop writing on WhatsApp.',
    examples: ['Sat 13 Feb 2027'],
    link: { text: 'Plan it again', path: '/', example: 'anniversary-or-birthday' }
  },
  come_back_company: {
    to: 'guest',
    category: 'MARKETING',
    when: 'After a company\'s day, 11 months by default, to whoever booked it if they agreed to offers; its playbook is off to start (R11)',
    body: 'Your company\'s day with {{name}} was on {{1}}. If it is time to plan the next one, pick a date and see the price at once, or ask us here. You said yes to our offers: reply STOP and we stop writing on WhatsApp.',
    examples: ['Fri 12 Mar 2027'],
    link: { text: 'Plan the next one', path: '/', example: 'team-day-out' }
  },
  come_back_quiet: {
    to: 'guest',
    category: 'MARKETING',
    when: 'After a first trip with nothing booked since, 90 days by default, to a guest who agreed to offers; its playbook is off to start (R11)',
    body: 'Thank you for your first trip with {{name}}, on {{1}}. Ready for another? Pick a mood, build a day of your own and see the price at once. You said yes to our offers: reply STOP and we stop writing on WhatsApp.',
    examples: ['Sat 13 Feb 2027'],
    link: { text: 'Build a day', path: '/', example: 'plan' }
  },
  around_news: {
    to: 'guest',
    when: 'In People around, someone asks for a seat at a guest\'s table, or says yes to theirs',
    body: 'News from People around on your {{name}} trip: {{1}}. {{2}} It\'s all on your trip\'s page, and you can turn it off there.',
    examples: ['someone would like a seat at your table', 'Say yes, or not this time.'],
    link: { text: 'Open People around', path: '/around/', example: 'SNCH-7KQ2MD?token=abc.def' }
  },
  plan_news: {
    to: 'guest',
    when: 'On a shared plan people ask to join: its organisers when someone asks, and whoever asked when they are answered',
    body: 'News from {{name}} about a trip you\'re planning or asked to join: {{1}}. {{2}} It\'s all on the plan\'s page.',
    examples: ['3 people ask to join your trip on Sat 13 March', 'Let them in, or say not this time.'],
    link: { text: 'Open the plan', path: '/g/', example: 'abcdefghjkmn' }
  },
  tip_news: {
    to: 'guest',
    when: 'A tip somebody sent is answered, or something comes of it: guests can book it, its first booking is done',
    body: 'News from {{name}} about the place you told us of, {{1}}: {{2}} Reply MY TIPS to see where each of your tips stands.',
    examples: ['Adukrom kente weavers', 'it is new to us, and we\'re working on it. You\'ve earned GHS 20.']
  },
  tip_late: {
    to: 'guest',
    when: 'A tip has waited for our answer longer than rule R24 says: once, for the tips somebody sent that day; off to start',
    body: 'You told {{name}} about {{1}}. We said we\'d tell you what we found, and it is taking longer than that. We\'re still looking, and there is nothing you need to do. Reply MY TIPS to see where each of your tips stands.',
    examples: ['Adukrom kente weavers']
  },
  plan_code: {
    to: 'guest',
    category: 'AUTHENTICATION',
    when: 'Someone starts or joins a shared plan',
    // Meta's own words, which it writes itself: only the code is ours
    body: '*{{1}}* is your verification code. For your security, do not share this code.',
    examples: ['123456'],
    link: { text: 'Copy code', path: '', example: '123456' }
  },
  hunt_news: {
    to: 'guest',
    urgent: true,
    when: 'A public hunt goes ahead, moves to its second day, or is off and refunded',
    body: 'News about the hunt in your {{name}} booking {{1}}: {{2}} The details are on your booking page.',
    examples: ['SNCH-7KQ2MD', 'Hill Town Hunt moves from Sat 13 Mar to Sat 20 Mar, same time, 10:00. Too few people had tickets by the cutoff. Your ticket has moved with it. If that day doesn\'t suit you, ask from your booking\'s page before Wed 17 Mar at 10:00 and all your money goes back.'],
    link: BOOKING_LINK
  },
  partner_ask: {
    to: 'partner',
    urgent: true,
    when: 'A guest has paid for a stop the partner must confirm',
    body: 'A {{name}} guest has paid for {{1}}, {{2}}, {{3}}. {{4}} Please answer by {{5}}, Ghana time: no answer by then counts as no, and the guest is refunded. This is booking {{6}}; tap Yes or No.',
    examples: ['Lake cruise', 'Sat 13 Feb, 10:00', '4 people', 'You\'re paid GH₵800.00.', '14:30 today', 'SNCH-7KQ2MD'],
    replies: ['Yes', 'No'],
    link: PARTNER_LINK
  },
  partner_booking: {
    to: 'partner',
    when: 'A guest has paid for a stop that is confirmed at once',
    body: 'New {{name}} booking, already confirmed: {{1}}, {{2}}, {{3}}. {{4}} This is booking {{5}}; there is nothing for you to answer.',
    examples: ['Lake cruise', 'Sat 13 Feb, 10:00', '4 people', 'You\'re paid GH₵800.00.', 'SNCH-7KQ2MD'],
    link: PARTNER_LINK
  },
  partner_reconfirm: {
    to: 'partner',
    when: 'Before the stop starts: 24 hours by default',
    body: 'Coming up from {{name}}: {{1}}, {{2}}, {{3}}. {{4}} This is booking {{5}}. If anything is in the way, tell us now on {{6}}, so we can look after the guest.',
    examples: ['Lake cruise', 'Sat 13 Feb, 10:00', '4 people', 'You\'re paid GH₵800.00.', 'SNCH-7KQ2MD', '+233 24 000 0000'],
    link: PARTNER_LINK
  },
  partner_cancelled: {
    to: 'partner',
    when: 'A booking the partner was told about is cancelled',
    body: 'A {{name}} booking is cancelled: {{1}}, {{2}}, booking {{3}}. The guests won\'t be coming, so please let their places go.',
    examples: ['Lake cruise', 'Sat 13 Feb, 10:00', 'SNCH-7KQ2MD'],
    link: PARTNER_LINK
  },
  gate_ask: {
    to: 'partner',
    when: 'A host asks a partner to pin the gate where guests meet them',
    body: 'Help guests of {{name}} find {{1}}. Next time you\'re at your gate for {{2}}, open the link below and take its photo. It takes about a minute. The link works for {{3}} and needs no sign-in.',
    examples: ['Gorge Walks', 'Guided gorge walk', '14 days'],
    link: { text: 'Pin my gate', path: '/pin/', example: 'kX3bQ9' }
  },
  partner_move: {
    to: 'partner',
    urgent: true,
    when: 'A guest asks to move a stop to another departure the same day, for the weather',
    body: 'Because of the forecast, a {{name}} guest asks to move {{1}} on {{2}} from {{3}} to {{4}}. {{5}} This is booking {{6}}. Nothing changes unless you say yes: tap Yes or No.',
    examples: ['Lake cruise', 'Sat 13 Feb', '14:00', '10:00', 'The guests and your pay stay the same.', 'SNCH-7KQ2MD'],
    replies: ['Yes', 'No'],
    link: PARTNER_LINK
  },
  partner_change: {
    to: 'partner',
    urgent: true,
    when: 'A guest asks for the next day, one more night or an indoor stop instead, for the weather',
    body: 'Because of the forecast, a {{name}} guest asks for {{1}}. {{2}} This is booking {{3}}. Nothing changes until everyone involved says yes: tap Yes or No.',
    examples: ['Lake cruise on Sun 14 Feb 10:00 instead of Sat 13 Feb 10:00', 'Please answer before the day.', 'SNCH-7KQ2MD'],
    replies: ['Yes', 'No'],
    link: PARTNER_LINK
  },
  partner_chase: {
    to: 'partner',
    urgent: true,
    when: 'The day before a stop with no yes or no yet: 18:00 by default (R26), then again until it is answered',
    body: 'We still need your answer for {{name}}: {{1}}, {{2}}, {{3}}. Please answer by {{4}}, Ghana time, so the guest knows their day is safe. This is booking {{5}}; tap Yes or No.',
    examples: ['Lake cruise', 'Sat 13 Feb, 10:00', '4 people', '20:00 today', 'SNCH-7KQ2MD'],
    replies: ['Yes', 'No'],
    link: PARTNER_LINK
  },
  driver_ask: {
    to: 'partner',
    urgent: true,
    when: 'A pick-up has no driver yet: 07:30 on the day by default, or the evening before an early one (R27)',
    body: 'A {{name}} pick-up needs its driver: {{1}}, {{2}}, {{3}}. Please send the driver\'s name, phone number and car by {{4}}, Ghana time. This is booking {{5}}; add them with the button below.',
    examples: ['Pick-up from Accra', 'Sat 13 Feb, 09:00', '1 car', '08:00', 'SNCH-7KQ2MD'],
    link: { text: 'Add the driver', path: '/admin/', example: 'volta-cabs/partner/drivers' }
  },
  driver_details: {
    to: 'guest',
    urgent: true,
    when: 'Their driver is known: the day before or the morning of the trip, and again when the driver changes',
    body: 'Your driver for your {{name}} trip on {{1}} is {{2}}, phone {{3}}, in {{4}}. Pick-up is {{5}}. Your booking is {{6}}, and its page has the plan.',
    examples: ['Sat 13 Feb', 'Kofi', '+233 20 000 0000', 'a white Toyota Hiace, GR 1234-24', 'at 09:00, Kotoka Terminal 3', 'SNCH-7KQ2MD'],
    link: BOOKING_LINK
  },
  trip_news: {
    to: 'guest',
    urgent: true,
    when: 'Something went wrong on a trip day, and whoever is on duty writes to the guest',
    body: 'News about your {{name}} trip, booking {{1}}: {{2}} A person is looking after it, and the details are on your booking page.',
    examples: ['SNCH-7KQ2MD', 'Your car has broken down, and I\'m sorry. I\'m finding another one and will ring you with the driver and the time.'],
    link: { text: 'Open your booking', path: '/booking/', example: 'SNCH-7KQ2MD?token=abc123.def456' }
  },
  duty_page: {
    to: 'team',
    urgent: true,
    when: 'Something on a trip day needs whoever is on duty; the next person is called when nobody taps in time',
    body: 'You\'re on duty for {{name}}: {{1}}. {{2}} Tap I\'ve got it, or the next person is called in {{3}} minutes.',
    examples: ['Lake cruise has no yes yet', 'SNCH-7KQ2MD, Sat 13 Feb, 10:00, Dodi World. 2 partners could stand in.', '10'],
    replies: ['I\'ve got it'],
    link: { text: 'Open the trip', path: '/admin/', example: '82brands/trip-days' }
  },
  team_alert: {
    to: 'team',
    urgent: true,
    when: 'Money needs a person, something on Today turns red, a partner\'s licence runs out or an occasion loses a product',
    body: 'An alert from {{name}}: {{1}}. {{2}} Open it to see what to do next.',
    examples: ['A refund didn\'t start', 'SNCH-7KQ2MD, GH₵600.00.'],
    link: { text: 'Open the back office', path: '/admin/', example: '82brands/system/payments' }
  }
} as const satisfies Record<string, TemplateDefinition>

export type TemplateName = keyof typeof WHATSAPP_TEMPLATES
export const TEMPLATE_NAMES = Object.keys(WHATSAPP_TEMPLATES) as TemplateName[]
export const templateDefinition = (name: TemplateName): TemplateDefinition => WHATSAPP_TEMPLATES[name]

/**
 * A template as Meta has it: every value numbered in the order it is read, the
 * platform's name among them, and `fill` to put a message's own values and the
 * name in that order.
 */
export function numbered(name: TemplateName, brandName = siteBrand().name): { body: string, examples: string[], fill: (own: string[]) => string[] } {
  const d = templateDefinition(name)
  const slots: string[] = []
  const body = d.body.replace(/\{\{(name|\d+)\}\}/g, (_, slot: string) => `{{${slots.push(slot)}}}`)
  const fill = (own: string[]) => slots.map(slot => slot === 'name' ? brandName : own[Number(slot) - 1]!)
  return { body, examples: fill(d.examples), fill }
}

/** A template filled in for one message; the count of values must match the words Meta approved */
export function template(name: TemplateName, body: string[], extra: { link?: string, replies?: string[] } = {}): WhatsAppTemplate {
  const d = templateDefinition(name)
  if (body.length !== d.examples.length) throw new Error(`${name} takes ${d.examples.length} values, got ${body.length}`)
  if (!!d.link !== (extra.link != null) || (d.replies?.length ?? 0) !== (extra.replies?.length ?? 0)) throw new Error(`${name}'s buttons don't match`)
  return { type: 'template', name, body: numbered(name).fill(body), ...(extra.link != null ? { link: extra.link } : {}), ...(extra.replies ? { replies: extra.replies } : {}) }
}

/** What Meta is sent to approve a template; `site` is this environment's address, which its button opens */
export function templateForMeta(name: TemplateName, site: string): Record<string, unknown> {
  const d = templateDefinition(name)
  // A code: Meta writes the body and the footer, and the button copies it. It can't arrive after it has run out
  if (d.category === 'AUTHENTICATION') {
    return {
      name,
      language: 'en',
      category: 'AUTHENTICATION',
      message_send_ttl_seconds: CODE_MINUTES * 60,
      components: [{ type: 'BODY', add_security_recommendation: true }, { type: 'FOOTER', code_expiration_minutes: CODE_MINUTES }, { type: 'BUTTONS', buttons: [{ type: 'OTP', otp_type: 'COPY_CODE', text: d.link!.text }] }]
    }
  }
  const { body, examples } = numbered(name)
  const buttons = [
    ...(d.replies ?? []).map(text => ({ type: 'QUICK_REPLY', text })),
    ...(d.link ? [{ type: 'URL', text: d.link.text, url: `${site}${d.link.path}{{1}}`, example: [`${site}${d.link.path}${d.link.example}`] }] : [])
  ]
  return {
    name,
    language: 'en',
    category: d.category ?? 'UTILITY',
    // Meta drops one it can't deliver in this time, so an old message never turns up after its text (12 hours is the longest it takes)
    message_send_ttl_seconds: d.urgent ? 3600 : 43200,
    components: [{ type: 'BODY', text: body, example: { body_text: [examples] } }, ...(buttons.length ? [{ type: 'BUTTONS', buttons }] : [])]
  }
}

/** The words as a person would read them, with the name and the examples in */
export function templatePreview(name: TemplateName): string {
  const { body, examples } = numbered(name)
  return examples.reduce((words, value, i) => words.replace(`{{${i + 1}}}`, value), body)
}
