/**
 * The pipeline's settings (#1095, D267, D439, D440): 82Brands' own, on System →
 * Pipeline. How old a next step or a quote may get before somebody acts is
 * not here: those limits are the rules R13 and R14 (#1086), which read what
 * `pipelineMeasures()` works out.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface PipelineRules {
  [k: string]: number | string
  /** A next step within this many days counts as due soon */
  soonDays: number
  /** The board shows a won or lost lead for this long after it was; the list keeps them all */
  closedDays: number
  /** A linked quote that goes out moves its lead to Quoted */
  quoteMoves: 'on' | 'off'
  /** Time to quote is worked out over the quotes of this many days */
  measureDays: number
  /** The most rows one CSV may hold */
  importRows: number
}

export const PIPELINE_RULES: RuleGroup<PipelineRules> = {
  key: 'pipeline',
  title: 'Pipeline',
  intro: 'How the board and its filters read, and what a linked quote does to its lead. How old a next step or a quote may get is a rule of its own, not set here.',
  noun: 'the pipeline\'s settings',
  applies: 'Applies at once, to every lead.',
  appliesTo: 'They apply at once, to every lead.',
  fields: [
    { key: 'soonDays', kind: 'number', label: 'A next step is due soon within', unit: 'days', min: 1, max: 60 },
    { key: 'closedDays', kind: 'number', label: 'The board keeps won and lost leads for', help: 'The list always has them.', unit: 'days', min: 7, max: 730 },
    { key: 'quoteMoves', kind: 'choice', label: 'When a linked quote is sent', help: 'Only a lead that is found, approached or talking moves. One already won or lost stays.', options: [{ value: 'on', label: 'Move the lead to Quoted' }, { value: 'off', label: 'Leave its stage alone' }] },
    { key: 'measureDays', kind: 'number', label: 'Time to quote is worked out over the last', unit: 'days', min: 7, max: 365 },
    { key: 'importRows', kind: 'number', label: 'Rows one CSV may hold', unit: 'count', min: 10, max: 2000 }
  ],
  defaults: { soonDays: 7, closedDays: 90, quoteMoves: 'on', measureDays: 90, importRows: 500 }
}
