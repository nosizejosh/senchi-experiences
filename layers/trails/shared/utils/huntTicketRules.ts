/**
 * Hunts by the ticket, as settings (#1114, D267, D517): System → Planner. A
 * hunt keeps the ones it was put on sale under, so a change never reaches
 * someone who has paid.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface HuntTicketRules {
  [k: string]: number | string
  open: 'on' | 'off'
  least: number
  most: number
  cutoffHours: number
  graceMinutes: number
  openHours: number
  ifShort: 'move' | 'refund'
}

export const HUNT_TICKET_RULES: RuleGroup<HuntTicketRules> = {
  key: 'hunt-tickets',
  title: 'Hunts by the ticket',
  intro: 'A public hunt on one day, sold per player, with a least and a most number. When too few have paid by the cutoff, everyone is moved to a second day or refunded in full, by itself, as its page said before they paid.',
  applies: 'Applies to hunts put on sale from now on. One already on sale keeps its own, and is still decided when this is off.',
  appliesTo: 'Hunts put on sale from now on follow them; those on sale keep theirs.',
  fields: [
    { key: 'open', kind: 'choice', label: 'Sell hunts by the ticket', help: 'Once one goes ahead, open it in System → Hunts: its ticket holders can\'t join a team until you do.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'least', kind: 'number', label: 'Least players, to begin with', help: 'Each hunt can have its own.', unit: 'count', min: 2, max: 60 },
    { key: 'most', kind: 'number', label: 'Most players, to begin with', help: 'Never more than its teams hold (Go hunts, People in a team).', unit: 'count', min: 2, max: 60 },
    { key: 'cutoffHours', kind: 'number', label: 'Decided before the start by', help: 'How long before it starts we count who has paid.', unit: 'hours', min: 24, max: 336 },
    { key: 'graceMinutes', kind: 'number', label: 'Wait at the cutoff for someone paying', help: 'Only when the places being paid for that minute would reach the least number.', unit: 'minutes', min: 0, max: 120 },
    { key: 'openHours', kind: 'number', label: 'Tell a person it isn\'t open yet', help: 'One that goes ahead has to be opened by hand. This long before its start, if nobody has, it joins the money that needs attention.', unit: 'hours', min: 1, max: 72 },
    { key: 'ifShort', kind: 'choice', label: 'Too few players, to begin with', help: 'Each hunt can have its own. A hunt moves once: short again, everyone is refunded.', options: [{ value: 'refund', label: 'Refund everyone in full' }, { value: 'move', label: 'Move everyone to a second day' }] }
  ],
  defaults: { open: 'off', least: 8, most: 24, cutoffHours: 72, graceMinutes: 30, openHours: 24, ifShort: 'refund' },
  cross: s => s.least > s.most ? 'The least number can\'t be more than the most.' : null
}
