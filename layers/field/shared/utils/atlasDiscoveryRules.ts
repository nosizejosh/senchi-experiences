/**
 * Atlas leads' settings (#1111, D267, D499, D500): 82Brands' own, in System →
 * Atlas leads. The Supply desk's own switch and cap are in System → AI desks.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface AtlasDiscoveryRules {
  [k: string]: number | string
  switch: 'on' | 'off'
  /** Pages the desk reads in one night */
  pagesANight: number
  /** Leads kept from one page */
  leadsAPage: number
  /** Leads waiting at once, before it stops proposing */
  waitingMost: number
  /** How many different people have to want a thing before anybody is told what it is */
  askedBy: number
  /** How long an ask is kept */
  askDays: number
  /** How long a page's words wait to be read */
  pageDays: number
}

export const ATLAS_DISCOVERY_RULES: RuleGroup<AtlasDiscoveryRules> = {
  key: 'atlas-leads',
  title: 'Atlas leads',
  intro: 'Whether leads are looked for each night, in the pages you paste and in what guests ask for and don\'t find.',
  noun: 'the atlas leads\' settings',
  applies: 'Applies from the next look.',
  appliesTo: 'They apply from the next look.',
  fields: [
    { key: 'switch', kind: 'choice', label: 'Looking for leads', help: 'Off, nothing is read, counted or proposed.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'pagesANight', kind: 'number', label: 'Pages the Supply desk reads in one night, at most', help: 'What is left waits for the next night.', unit: 'count', min: 1, max: 30 },
    { key: 'leadsAPage', kind: 'number', label: 'Leads kept from one page, at most', help: 'More than eight may need more tokens a call: System → AI desks, Supply.', unit: 'count', min: 1, max: 20 },
    { key: 'waitingMost', kind: 'number', label: 'Stop proposing when this many wait for you', help: 'A page is read only while there is room for all its leads.', unit: 'count', min: 20, max: 500 },
    { key: 'askedBy', kind: 'number', label: 'Tell us what guests want once this many ask', help: 'Asked for by fewer, it is only counted, so no guest can be told by what they wanted. Never under three: one guest can be counted once in the planner and once on WhatsApp.', unit: 'count', min: 3, max: 50 },
    { key: 'askDays', kind: 'number', label: 'Forget what a guest looked for after', help: 'A month\'s report needs its whole month. The privacy notice says within 90 days.', unit: 'days', min: 35, max: 90 },
    { key: 'pageDays', kind: 'number', label: 'Delete a page\'s words if the desk hasn\'t read them after', help: 'Once read they go at once.', unit: 'days', min: 7, max: 90 }
  ],
  defaults: { switch: 'off', pagesANight: 5, leadsAPage: 8, waitingMost: 100, askedBy: 3, askDays: 35, pageDays: 30 }
}
