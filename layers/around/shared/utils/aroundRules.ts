/**
 * People around's settings (#935, D267, D387). The switch and the numbers are
 * 82Brands' (System → Planner); whether a host's own guests are offered it is
 * the host's (Settings → Booking rules).
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { COUNT_FLOOR } from './around'

export interface AroundRules {
  [k: string]: number | string
  open: 'on' | 'off'
  /** The lawyer's word on the 18-and-over dialog and the chat: the live site needs it beside the switch (D409) */
  lawyer: 'waiting' | 'yes'
  /** A message when someone asks, and when someone says yes (D410) */
  tell: 'on' | 'off'
  daysBefore: number
  picks: number
  countFrom: number
  seats: number
  tables: number
  asks: number
  keepDays: number
}
export const AROUND_RULES: RuleGroup<AroundRules> = {
  key: 'people-around',
  title: 'People around',
  intro: 'Guests who turn it on see what others in the region are up for, and join a table someone has opened. Nobody sees a list of people, a town or a place to stay.',
  applies: 'Applies at once. Off, it goes from every booking and nobody can see anyone; on again, those who had it on are back.',
  fields: [
    { key: 'open', kind: 'choice', label: 'People around', help: 'On the live site it also needs the lawyer\'s yes, below.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'lawyer', kind: 'choice', label: 'The lawyer has said yes', help: 'To the 18-and-over dialog, the chat and the privacy notice. Until then the live site stays off whatever the switch says; the test site doesn\'t wait for it.', options: [{ value: 'waiting', label: 'Not yet' }, { value: 'yes', label: 'Yes' }] },
    { key: 'tell', kind: 'choice', label: 'Message guests', help: 'When someone asks for a seat at their table, and when they get a yes. By WhatsApp or a text, and email. It names nobody.', options: [{ value: 'on', label: 'Yes' }, { value: 'off', label: 'No' }] },
    { key: 'daysBefore', kind: 'number', label: 'Others can see a guest from', help: 'Before the trip starts. The guest can choose fewer.', unit: 'days', min: 0, max: 14 },
    { key: 'picks', kind: 'number', label: 'Things a guest can be up for, at most', unit: 'count', min: 1, max: 5 },
    { key: 'countFrom', kind: 'number', label: 'A number shows from this many people', help: 'Never fewer than three: one or two would say who.', unit: 'count', min: COUNT_FLOOR, max: 20 },
    { key: 'seats', kind: 'number', label: 'Seats a guest can offer at a table, at most', unit: 'count', min: 1, max: 10 },
    { key: 'tables', kind: 'number', label: 'Tables a guest can have open at once', unit: 'count', min: 1, max: 5 },
    { key: 'asks', kind: 'number', label: 'Seats a guest can be waiting to hear about at once', unit: 'count', min: 1, max: 10 },
    { key: 'keepDays', kind: 'number', label: 'Their name, tables and chats are cleared after the trip by', unit: 'days', min: 7, max: 90 }
  ],
  defaults: { open: 'off', lawyer: 'waiting', tell: 'on', daysBefore: 3, picks: 3, countFrom: 3, seats: 4, tables: 2, asks: 3, keepDays: 30 }
}

export interface AroundHostRules { [k: string]: number | string, offered: 'on' | 'off' }
export const AROUND_HOST_RULES: RuleGroup<AroundHostRules> = {
  key: 'people-around-stays',
  title: 'People around',
  intro: 'Whether your guests are offered a way to meet other guests in the region. They choose it themselves, and nobody is told where they are staying.',
  hostOwned: true,
  applies: 'Applies at once, to guests who already have it on too.',
  appliesTo: 'Applies at once, to guests who already have it on too.',
  fields: [
    { key: 'offered', kind: 'choice', label: 'Offer it to your guests', help: 'Off, your guests never see it, and any who turned it on are out of sight at once.', options: [{ value: 'on', label: 'Yes' }, { value: 'off', label: 'No' }] }
  ],
  defaults: { offered: 'on' }
}
