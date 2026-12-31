import { cedisTyped, type LeadInput } from '../../shared/utils/pipeline'
import type { LeadDraft } from '../components/PipelineFields.vue'

/** A lead as the form holds it: every box a string */
export const leadDraft = (l?: Partial<LeadInput & { ownerId: string | null }>): LeadDraft => ({
  kind: l?.kind ?? 'company', name: l?.name ?? '', contactName: l?.contactName ?? '', contactRole: l?.contactRole ?? '',
  value: l?.valuePesewas != null ? (l.valuePesewas / 100).toLocaleString('en-GB', { minimumFractionDigits: l.valuePesewas % 100 ? 2 : 0 }) : '',
  source: l?.source ?? '', ownerId: l?.ownerId ?? 'nobody', nextStep: l?.nextStep ?? '', nextOn: l?.nextOn ?? '', notes: l?.notes ?? ''
})

/** What the form would send; `{ problem }` when the value isn't an amount */
export function leadFromDraft(d: LeadDraft): { problem: string } | { body: Record<string, unknown> } {
  const valuePesewas = cedisTyped(d.value)
  if (Number.isNaN(valuePesewas)) return { problem: 'Type the value in cedis, like 12,000 or 1,250.50, or leave it empty.' }
  const t = (s: string) => s.trim() || null
  return { body: { kind: d.kind, name: d.name.trim(), contactName: t(d.contactName), contactRole: t(d.contactRole), valuePesewas, source: t(d.source), ownerId: d.ownerId === 'nobody' ? null : d.ownerId, nextStep: t(d.nextStep), nextOn: d.nextOn || null, notes: t(d.notes) } }
}
