/**
 * Ask Help's settings on D268's pattern (#670, D269, D278): System → Concierge
 * → Ask Help, stored as `rules.ask_help`, saved through
 * `PUT /api/admin/rules/ask_help` with two-step sign-in, a reason and the
 * version read. Who is offered it is three on/off choices; guests stay off
 * in code until D239's answer, so they are not a setting. Defaults are
 * `ASK_HELP_DEFAULTS`, the values D269 shipped with.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { ASK_HELP_DEFAULTS, type AskHelpSettings } from './askHelp'

export interface AskHelpRules {
  [k: string]: number | string
  capCedis: number
  alertPercent: number
  perPersonPerDay: number
  testers: 'on' | 'off'
  hosts: 'on' | 'off'
  partners: 'on' | 'off'
}

const ON_OFF = [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]
const word = (b: boolean) => (b ? 'on' : 'off') as 'on' | 'off'
const D = ASK_HELP_DEFAULTS

export const ASK_HELP_RULES: RuleGroup<AskHelpRules> = {
  key: 'ask_help',
  title: 'Ask Help\'s settings',
  noun: 'Ask Help\'s settings',
  applies: 'Ask Help follows them within 15 seconds.',
  intro: 'What Ask Help may spend a month from 82Brands profit, when the attention emails hear about it, how many questions one person may ask a day, and who is offered it. Sys-admins can always ask.',
  fields: [
    { key: 'capCedis', kind: 'number', label: 'Monthly cap', help: '0 turns Ask Help off; Help\'s search stays.', unit: 'cedis', min: 0, max: 5000 },
    { key: 'alertPercent', kind: 'number', label: 'Email the attention list at', help: 'Once a month, at this share of the cap.', unit: 'percent', min: 10, max: 99 },
    { key: 'perPersonPerDay', kind: 'number', label: 'Questions a person may ask a day', help: 'Ghana time; six a minute stays the most.', unit: 'count', min: 1, max: 200 },
    { key: 'testers', kind: 'choice', label: 'Offered to testers', options: ON_OFF },
    { key: 'hosts', kind: 'choice', label: 'Offered to hosts', options: ON_OFF },
    { key: 'partners', kind: 'choice', label: 'Offered to partners', options: ON_OFF }
  ],
  defaults: { capCedis: D.capCedis, alertPercent: D.alertPercent, perPersonPerDay: D.perPersonPerDay, testers: word(D.testers), hosts: word(D.hosts), partners: word(D.partners) }
}

/** The rules as the code reads them: on/off as true/false */
export function askHelpSettingsOf(r: AskHelpRules): AskHelpSettings {
  return { capCedis: r.capCedis, alertPercent: r.alertPercent, perPersonPerDay: r.perPersonPerDay, testers: r.testers === 'on', hosts: r.hosts === 'on', partners: r.partners === 'on' }
}
