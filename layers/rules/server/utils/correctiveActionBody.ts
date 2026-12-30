import type { H3Event } from 'h3'
import { z } from '../../../shared/app/utils/zod'
import { CORRECTIVE_CAUSES, DONE_BY_HAND, KIND_LIST, LASTING } from '../../shared/utils/correctiveAction'

/** What the corrective actions' routes take (#1126). The rules are in `correctiveActions.ts`; lengths here only stop a body no form could send */
const words = z.string().max(4000)
const keys = <K extends string>(o: Record<K, unknown>) => Object.keys(o) as [K, ...K[]]
const basedOn = z.string().max(40)
export const stepBody = z.object({
  step: z.enum(DONE_BY_HAND), basedOn, words, cause: z.enum(keys(CORRECTIVE_CAUSES)).optional(), code: z.boolean().optional(), pullRequest: z.string().max(300).nullish(),
  changedKind: z.enum(keys(LASTING)).optional(), changedRef: z.string().max(1000).optional()
})
export const checkBody = z.object({ held: z.boolean(), words, basedOn })
export const reviewBody = z.object({ words })
export const answerBody = z.object({ conversation: z.string().uuid(), message: z.number().int().min(0).max(1000), words })
export const ownersBody = z.object({ owners: z.object(Object.fromEntries(KIND_LIST.map(k => [k, z.string().min(1).max(60)]))), reason: z.string().max(300), basedOn: basedOn.nullable() })

export async function readCorrective<T>(event: H3Event, shape: { safeParse: (v: unknown) => { success: true, data: T } | { success: false } }): Promise<T> {
  const parsed = shape.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'One of those fields can\'t be read. Reload the page and try again.' })
  return parsed.data
}
