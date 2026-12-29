import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

/** How long something waits for a yes (#1090, D451), a setting (D267): what is waiting keeps the time it was given */
export const APPROVAL_RULES: RuleGroup = {
  key: 'approvals',
  title: 'Approvals',
  intro: 'How long something waits for a yes before it runs out. Nothing is done after that.',
  applies: 'It applies to what is asked from now on. What waits already keeps its time.',
  appliesTo: 'What is asked from now on follows it. What waits already keeps its time.',
  fields: [
    { key: 'hours', kind: 'number', label: 'Runs out after', help: 'A playbook\'s suggestion, an AI desk\'s draft or a change somebody asked for.', unit: 'hours', min: 1, max: 720 },
    { key: 'moneyHours', kind: 'number', label: 'Money runs out after', help: 'Shorter, since what is left on a payment changes.', unit: 'hours', min: 1, max: 168 }
  ],
  defaults: { hours: 72, moneyHours: 48 }
}
