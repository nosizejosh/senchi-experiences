import type { AiRefusal } from '../../shared/utils/aiDesks'
import type { AiDeskRules } from '../../shared/utils/aiDeskRules'

export interface DeskState { on: boolean, why: Extract<AiRefusal, 'switched_off' | 'no_key' | 'not_tested' | 'over_cap'> | null, spentPesewas: number, capPesewas: number, near: boolean }

/** Whether a staff desk may work: switched on, a key, tests passed with the model in use, and room under its cap, in that order (#1093, #1094) */
export function staffState(rules: AiDeskRules, ready: { keySet: boolean, tested: boolean }, spentPesewas: number): DeskState {
  const capPesewas = rules.capCedis * 100
  const why = rules.switch !== 'on' ? 'switched_off' as const : !ready.keySet ? 'no_key' as const : !ready.tested ? 'not_tested' as const : spentPesewas >= capPesewas ? 'over_cap' as const : null
  return { on: !why, why, spentPesewas, capPesewas, near: spentPesewas >= capPesewas * rules.alertPercent / 100 }
}

/** Why a call gave no answer: it ran out of tokens part way, the provider's safeguards stopped it, it was still asking for tools at its last call, or it said nothing */
export const noAnswerReason = (r: { calls: number, messages: Array<{ role: string }>, stopped?: 'cut_off' | 'declined' } | null, limit: number) =>
  r?.stopped ?? (r && r.calls >= limit && r.messages.at(-1)?.role === 'tool' ? 'too_many' as const : 'failed' as const)
