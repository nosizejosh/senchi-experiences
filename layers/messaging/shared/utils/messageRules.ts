/**
 * When WhatsApp's own messages go (#43, D267, D300), as settings: System →
 * Reminders. They apply only while WhatsApp is on; the hours they may go in
 * are the push reminders' (`reminderRules.ts`).
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface MessageRules {
  [k: string]: number | string
  /** A guest's first and second reminder, days before the trip */
  tripFirstDays: number
  tripSecondDays: number
  /** The morning message on the day of the trip, from this time (minutes after midnight) */
  tripTodayFrom: number
  /** …or this long before the day starts, when that is earlier (a 07:00 pick-up) */
  tripTodayLead: number
  /** A balance's first reminder, days before it is due; another goes on the day */
  balanceDaysAhead: number
  /** A partner's reminder, hours before the stop starts */
  partnerReconfirmHours: number
  /** How was it?, days after the trip ends */
  reviewDays: number
  reviews: 'on' | 'off'
  /** Whether a tap on Yes or No in WhatsApp answers the ask, or only links to it (#507, D301) */
  partnerAnswers: 'buttons' | 'link'
  /** An urgent message WhatsApp took but hasn't delivered gets its text after this long; any other after `undeliveredHours` */
  urgentTextMinutes: number
  undeliveredHours: number
  /** People waiting for an occasion are told when it opens (#715, D339), this long after, so a page opened by mistake can be closed first */
  openings: 'on' | 'off'
  openingWaitMinutes: number
  /** Messages in a row the concierge can't make out before a person takes the chat (D238) */
  missesBeforePerson: number
  /** A guest who writes again after a person's reply brings another email only this long after the last */
  chatEmailGapHours: number
}

export const MESSAGE_RULES: RuleGroup<MessageRules> = {
  key: 'whatsapp_messages',
  title: 'WhatsApp messages',
  inSentence: 'WhatsApp messages',
  intro: 'When the messages that come with WhatsApp go to guests and partners. They go only while WhatsApp is on (an occasion that opens goes by text and email without it), inside the push reminders\' hours above. A change applies from the next run; what was sent stays sent.',
  applies: 'They apply from the next run.',
  fields: [
    { key: 'tripFirstDays', kind: 'number', label: 'A guest\'s first reminder, before the trip', unit: 'days', min: 3, max: 30 },
    { key: 'tripSecondDays', kind: 'number', label: 'The second reminder', unit: 'days', min: 1, max: 7 },
    { key: 'tripTodayFrom', kind: 'number', label: 'The morning of the trip, from', help: 'With where to meet, and the driver\'s number when there is a pick-up. Not sent once the day has started.', unit: 'time', min: 300, max: 600, step: 15 },
    { key: 'tripTodayLead', kind: 'number', label: '…or this long before the day starts, if that is earlier', help: 'So a 07:00 pick-up hears before it leaves.', unit: 'minutes', min: 30, max: 180, step: 15 },
    { key: 'balanceDaysAhead', kind: 'number', label: 'A balance\'s reminder, before it is due', help: 'Another goes on the day itself.', unit: 'days', min: 1, max: 14 },
    { key: 'partnerReconfirmHours', kind: 'number', label: 'A partner\'s reminder, before the stop starts', unit: 'hours', min: 12, max: 72 },
    { key: 'reviews', kind: 'choice', label: 'Ask guests how it was', help: 'By WhatsApp, and on their booking page whether WhatsApp is on or not. Never after a funeral weekend.', options: [{ value: 'on', label: 'Ask' }, { value: 'off', label: 'Don\'t ask' }] },
    { key: 'reviewDays', kind: 'number', label: '…this long after the trip ends', unit: 'days', min: 1, max: 7, showIf: { key: 'reviews', equals: 'on' } },
    { key: 'openings', kind: 'choice', label: 'When an occasion can be booked, people who asked to hear', help: 'Once each, by WhatsApp or text, or by email. Nobody is told while its page is only collecting names.', options: [{ value: 'on', label: 'Are told' }, { value: 'off', label: 'Aren\'t told' }] },
    { key: 'openingWaitMinutes', kind: 'number', label: '…this long after it opens', help: 'Closed again before then, nobody is told.', unit: 'minutes', min: 15, max: 1440, step: 15, showIf: { key: 'openings', equals: 'on' } },
    { key: 'partnerAnswers', kind: 'choice', label: 'A partner\'s Yes or No in WhatsApp', help: 'To an ask, or to a move or change for the weather. A no to an ask still asks for a reason and a second tap before the guest is refunded.', options: [{ value: 'buttons', label: 'Answers the ask' }, { value: 'link', label: 'Sends them to their page to answer' }] },
    { key: 'urgentTextMinutes', kind: 'number', label: 'An ask, news about the weather, an alert or the morning message is texted if not delivered after', help: 'WhatsApp keeps trying a phone with no data and tells us nothing.', unit: 'minutes', min: 10, max: 120, step: 5 },
    { key: 'undeliveredHours', kind: 'number', label: 'Any other message, after', help: 'In the day\'s hours.', unit: 'hours', min: 2, max: 36 },
    { key: 'missesBeforePerson', kind: 'number', label: 'The concierge passes a chat to a person after', help: 'Messages in a row it couldn\'t make out or answer. Asking for a person passes it on at once.', unit: 'count', min: 1, max: 5 },
    { key: 'chatEmailGapHours', kind: 'number', label: 'The host is emailed again about the same chat after', help: 'When the guest writes again after a reply. Today and Inbox show it at once either way.', unit: 'hours', min: 1, max: 24 }
  ],
  cross: s => s.tripSecondDays >= s.tripFirstDays ? 'The second reminder must be closer to the trip than the first.' : null,
  defaults: { tripFirstDays: 7, tripSecondDays: 2, tripTodayFrom: 480, tripTodayLead: 90, balanceDaysAhead: 3, partnerReconfirmHours: 24, reviews: 'on', reviewDays: 1, openings: 'on', openingWaitMinutes: 60, partnerAnswers: 'buttons', urgentTextMinutes: 30, undeliveredHours: 12, missesBeforePerson: 2, chatEmailGapHours: 1 }
}
