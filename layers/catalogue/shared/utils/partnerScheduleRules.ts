/**
 * Who changes the days and start times of a partner's product (#745, D267,
 * D325): a host rule with a platform default. By default the partner changes
 * its own and the host is told; a host that would rather decide keeps it to
 * itself, and the partner asks. Closing a date is the partner's either way:
 * it can only sell less.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface PartnerScheduleRules {
  [k: string]: number | string
  /** `partner`: at once, the host is told; `host`: only the host */
  changedBy: 'partner' | 'host'
}

export const PARTNER_SCHEDULE_RULES: RuleGroup<PartnerScheduleRules> = {
  key: 'partner-schedule',
  title: 'Partners\' days and times',
  inSentence: 'who changes partners\' days and times',
  intro: 'Who changes the days and start times of what a partner supplies. Partners can always close a date themselves, because that only sells less.',
  appliesTo: 'Partners see it the next time they open Days and times. Days, times and bookings stay as they are.',
  hostOwned: true,
  fields: [
    {
      key: 'changedBy',
      kind: 'choice',
      label: 'Days and start times are changed by',
      help: 'How many each time takes stays the host\'s either way.',
      options: [
        { value: 'partner', label: 'The partner, and the host is told' },
        { value: 'host', label: 'The host; partners ask' }
      ]
    }
  ],
  defaults: { changedBy: 'partner' }
}
