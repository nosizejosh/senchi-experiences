/**
 * The guide's settings (#1128, D267, D514, D516): 82Brands' own, in System →
 * Atlas. When people who asked are told isn't here: that is the same rule as
 * an occasion's (`MESSAGE_RULES.openings`, D339), in System → Reminders.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface GuideRules {
  [k: string]: number | string
  /** off | on */
  guide: string
  /** This many people asking to be told… */
  wantedBy: number
  /** …in this many days puts a place at the top of the scouts' list */
  wantedDays: number
}

export const GUIDE_RULES: RuleGroup<GuideRules> = {
  key: 'guide',
  title: 'The guide',
  inSentence: 'the guide\'s settings',
  intro: 'The atlas\'s public pages. A place is on them only once its words are written for guests and somebody publishes it, and only with a yes on file from whoever may give it.',
  applies: 'They apply at once.',
  appliesTo: 'They apply at once.',
  fields: [
    { key: 'guide', kind: 'choice', label: 'The guide is', help: 'Off, its pages aren\'t there, and nobody who asked to hear is told.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'wantedBy', kind: 'number', label: 'A place goes to the top of the scouts\' list when this many ask to be told', help: 'People, not taps: asking twice counts once.', unit: 'count', min: 2, max: 500 },
    { key: 'wantedDays', kind: 'number', label: '…in this long', unit: 'days', min: 7, max: 365 }
  ],
  defaults: { guide: 'off', wantedBy: 15, wantedDays: 60 }
}
