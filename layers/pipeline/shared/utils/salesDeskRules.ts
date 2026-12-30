/**
 * The sales desk's own settings (#1096, D267, D471 to D473): on System →
 * Pipeline. Its switch, cap and model limits are the gateway's (System → AI
 * desks). When a step is late and how many quotes should be out are the rules
 * R13 and R15, read from the rulebook and never set here.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface SalesDeskRules {
  [k: string]: number | string
  /** The most drafts one hourly look writes */
  aLook: number
  /** The most words in one message */
  maxWords: number
  /** Leads in the batch it proposes when too few quotes are out */
  batchLeads: number
}

export const SALES_DESK_RULES: RuleGroup<SalesDeskRules> = {
  key: 'sales-desk',
  title: 'The sales desk\'s drafts',
  intro: 'How much the AI Sales desk writes by itself, and how long a message may be. Its switch and monthly cap are in System → AI desks.',
  noun: 'the sales desk\'s settings',
  applies: 'Applies to what it writes from now on.',
  appliesTo: 'They apply to what it writes from now on.',
  fields: [
    { key: 'aLook', kind: 'number', label: 'Drafts written in one hourly look, at most', help: 'What is left waits for the next hour.', unit: 'count', min: 1, max: 20 },
    { key: 'maxWords', kind: 'number', label: 'Words in one message, at most', unit: 'count', min: 40, max: 200 },
    { key: 'batchLeads', kind: 'number', label: 'Leads in the next batch it proposes', help: 'Once a week, while too few company quotes are out (rule R15).', unit: 'count', min: 1, max: 20 }
  ],
  defaults: { aLook: 10, maxWords: 120, batchLeads: 5 }
}
