import { z } from '../../../shared/app/utils/zod'
import { LEAD_KINDS, LEAD_STAGES } from '../../shared/utils/pipeline'

/** A lead's fields as the routes take them; the rules are leadProblem(). Lengths here only stop a body no form could send */
const words = z.string().max(4000).nullable()
export const leadFields = z.object({
  kind: z.enum(LEAD_KINDS),
  name: z.string().max(400),
  contactName: words,
  contactRole: words,
  stage: z.enum(LEAD_STAGES),
  valuePesewas: z.number().int().nullable(),
  source: words,
  ownerId: z.string().uuid().nullable(),
  nextStep: words,
  nextOn: z.string().max(10).nullable(),
  notes: words
})
