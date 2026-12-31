import type { RetentionRules } from '../../../booking/shared/utils/retentionRules'
import { memoryKeptUntil } from '../../../booking/shared/utils/retention'

/** The last day a prospect is kept (#1139): months after the last anyone did with it, fewer once it said no. `rules` are the ones in force when we first had it */
export const prospectKeptUntil = (p: { status: string, last: Date }, rules: Pick<RetentionRules, 'prospectMonths' | 'prospectNoMonths'>): string =>
  memoryKeptUntil(p.last.toISOString().slice(0, 10), p.status === 'declined' ? rules.prospectNoMonths : rules.prospectMonths)
