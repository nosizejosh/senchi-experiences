/** How sure a gate's pin must be, and how long its links live (#1307, D484, D267): System → Planner */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface GateRules { [k: string]: number, sureMetres: number, farKm: number, movedMetres: number, movedDays: number, askDays: number, guestHours: number }

export const GATE_RULES: RuleGroup<GateRules> = {
  key: 'gates',
  title: 'Gates',
  intro: 'The pin, the photo and the words that take a guest or a driver the last hundred metres.',
  applies: 'It applies at once, to gates pinned already too.',
  appliesTo: 'Every gate\'s page, and the next one pinned.',
  fields: [
    { key: 'sureMetres', kind: 'number', unit: 'metres', label: 'The phone must be sure to within', help: 'Less sure than this, whoever pins it is asked to try again. They can still use it, and the page then doesn\'t say it was checked at the gate.', min: 5, max: 200 },
    { key: 'farKm', kind: 'number', unit: 'km', label: 'Ask again when the pin is this far from the town', help: 'The town is the product\'s, or the business\'s.', min: 1, max: 100 },
    { key: 'movedMetres', kind: 'number', unit: 'metres', label: 'A gate has moved when its pin moves', help: 'A smaller change is the same gate, pinned better.', min: 10, max: 1000 },
    { key: 'movedDays', kind: 'number', unit: 'days', label: 'Say that it moved for', help: '0 never says it.', min: 0, max: 365 },
    { key: 'askDays', kind: 'number', unit: 'days', label: 'A link to pin a gate works for', help: 'Whoever has it can pin that one gate and nothing else.', min: 1, max: 60 },
    { key: 'guestHours', kind: 'number', unit: 'hours', label: 'A guest\'s own gate closes this long after their pick-up\'s day', help: 'Some hours, for a pick-up late at night. It is deleted the night after it closes.', min: 0, max: 24 }
  ],
  defaults: { sureMetres: 30, farKm: 5, movedMetres: 25, movedDays: 30, askDays: 14, guestHours: 6 }
}
