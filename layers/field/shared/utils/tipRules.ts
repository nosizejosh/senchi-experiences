/**
 * Spotters' tips (#1110, D267, D507, D508): 82Brands' own, in System → Tips.
 * How soon a tip is answered (R24), how many bad ones hold a spotter's rewards
 * and what one person may earn in a month (R25) aren't here: those are rules
 * in the rulebook (D430), so each is one number in one place.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface TipRules {
  [k: string]: number | string
  /** off | on */
  tips: string
  newPesewas: number
  livePesewas: number
  bookedPesewas: number
  /** The scout's fee, for a partner who brings another */
  partnerPesewas: number
  /** For everyone together, in a calendar month */
  monthPesewas: number
  /** off | on: on needs the accountant's word on tax (D508) */
  cash: string
  /** off | on: a message to whoever waits past R24's days; on needs Meta's yes to `tip_late` (#1375, D539) */
  late: string
  tipsADay: number
  askHours: number
  photoDays: number
  keepMonths: number
}

export const TIP_RULES: RuleGroup<TipRules> = {
  key: 'tips',
  title: 'Tips',
  inSentence: 'the settings for tips',
  intro: 'Anyone can tell us of a place by WhatsApp: they write TIP and its name. A reward is given only for what comes of it. How soon we answer is rule R24, and how many bad tips hold somebody\'s rewards, and the most one person may earn in a month, is rule R25, both in System → Rules.',
  applies: 'It applies from now on. What was earned already keeps its amount.',
  appliesTo: 'They apply from now on. What was earned already keeps its amount.',
  fields: [
    { key: 'tips', kind: 'choice', label: 'Take tips on WhatsApp', help: 'Off, a message that says TIP is an ordinary chat, and nothing is given or sent. It needs WhatsApp to be on.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'newPesewas', kind: 'number', label: 'When we answer that it is new', unit: 'pesewas', min: 0, max: 50_000 },
    { key: 'livePesewas', kind: 'number', label: 'When guests can book it', unit: 'pesewas', min: 0, max: 100_000 },
    { key: 'bookedPesewas', kind: 'number', label: 'After its first booking is done', help: 'Once the day is over and the guest\'s money stayed with us.', unit: 'pesewas', min: 0, max: 200_000 },
    { key: 'partnerPesewas', kind: 'number', label: 'A partner who brings another partner', help: 'The same as a scout\'s fee, in place of the first two. It is earned when the new partner passes our call.', unit: 'pesewas', min: 0, max: 200_000 },
    { key: 'monthPesewas', kind: 'number', label: 'All rewards in a month, at most', help: 'For everyone together. One that would go past it waits for the next month. GH₵600 is for 2027: look at it again for 2028.', unit: 'pesewas', min: 0, max: 2_000_000 },
    { key: 'cash', kind: 'choice', label: 'Rewards in cash', help: 'Leave it off until the accountant has said how small rewards are taxed. On, a spotter you set to cash is paid from the payout list, by a sys-admin. Everyone else gets trip credit.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'late', kind: 'choice', label: 'Say when our answer is late', help: 'One message to whoever sent a tip that has waited longer than rule R24 says. Leave it off until Meta has approved the message tip_late: send it for approval in System → Reminders.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'tipsADay', kind: 'number', label: 'Tips one number can send in a day', unit: 'count', min: 1, max: 100 },
    { key: 'askHours', kind: 'number', label: 'A tip takes a pin, a photo or a phone number for', help: 'After its last question. Later, what they send is an ordinary chat again.', unit: 'hours', min: 1, max: 72 },
    { key: 'photoDays', kind: 'number', label: 'Its photo is deleted after our answer in', unit: 'days', min: 1, max: 180 },
    { key: 'keepMonths', kind: 'number', label: 'A spotter\'s number is forgotten after', help: 'Counted from their last tip or reward.', unit: 'months', min: 3, max: 60 }
  ],
  defaults: { tips: 'off', newPesewas: 2000, livePesewas: 5000, bookedPesewas: 10_000, partnerPesewas: 8000, monthPesewas: 60_000, cash: 'off', late: 'off', tipsADay: 10, askHours: 24, photoDays: 30, keepMonths: 24 }
}
