import type { H3Event } from 'h3'
import { z } from '../../../shared/app/utils/zod'
import { PAPER_KINDS, RISK_CATEGORIES, type PaperKind, type RiskCategory } from '../../shared/utils/riskRegister'

/** What the register's routes take (#1125). The rules are riskProblem() and paperProblem(); lengths here only stop a body no form could send */
const words = z.string().max(4000)
const keys = <K extends string>(o: Record<K, unknown>) => Object.keys(o) as [K, ...K[]]
export const riskFields = z.object({
  name: words, category: z.enum(keys<RiskCategory>(RISK_CATEGORIES)), likelihood: z.number().int(), impact: z.number().int(), ownerId: z.string().uuid().nullable(),
  warningRules: z.array(z.string().max(20)).max(40), signs: words.nullable(), mitigations: words
})
export const paperFields = z.object({ name: words, kind: z.enum(keys<PaperKind>(PAPER_KINDS)), lapsesOn: z.string().max(10).nullable(), everyMonths: z.number().int().nullable(), ownerId: z.string().uuid().nullable(), note: words.nullable() })
/** Why, and the version the page showed */
export const changing = z.object({ reason: words.nullish(), basedOn: z.string().max(40) })
export const closing = changing.extend({ closed: z.boolean() })

export async function readRisk<T>(event: H3Event, shape: { safeParse: (v: unknown) => { success: true, data: T } | { success: false } }): Promise<T> {
  const parsed = shape.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'One of those fields can\'t be read. Reload the page and try again.' })
  return parsed.data
}
