/**
 * Channel cost's own settings (#1097, D267, D501): its switch, off to start,
 * and how a product's contribution is averaged. The limit itself, how many
 * days over it make a breach and how many ratings a product needs first are
 * the rules R8 and R9, read from the rulebook and never set here.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface ChannelCostRules {
  [k: string]: number | string
  on: 'off' | 'on'
  /** How far back a product's bookings count towards what one leaves us */
  contributionDays: number
  /** Fewer than this and nobody can say yet */
  leastBookings: number
  /** Days of Meta's spend read again each morning: it puts its own figures right for a while */
  readDays: number
}

export const CHANNEL_COST_RULES: RuleGroup<ChannelCostRules> = {
  key: 'channel-cost',
  title: 'How channel cost works',
  intro: 'Whether campaigns are logged and held against what their product leaves us. The limit, the days over it and the ratings a product needs are the rules R8 and R9.',
  noun: 'how channel cost works',
  applies: 'The page follows at once; the rules from the next morning.',
  appliesTo: 'The page follows at once; the rules from the next morning.',
  fields: [
    { key: 'on', kind: 'choice', label: 'Channel cost', help: 'Off, no campaign can be logged, nothing is read from Meta and no rule is tested on one.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'contributionDays', kind: 'number', label: 'What a booking leaves us is averaged over the last', help: 'A product\'s own bookings, however they came.', unit: 'days', min: 30, max: 365 },
    { key: 'leastBookings', kind: 'number', label: 'Bookings a product needs before its average counts', help: 'With fewer, its campaigns have no limit yet and none is over one.', unit: 'count', min: 1, max: 50 },
    { key: 'readDays', kind: 'number', label: 'Read Meta\'s spend again for the last', help: 'Each morning. Meta corrects its figures for some days.', unit: 'days', min: 1, max: 28 }
  ],
  defaults: { on: 'off', contributionDays: 90, leastBookings: 3, readDays: 7 }
}
