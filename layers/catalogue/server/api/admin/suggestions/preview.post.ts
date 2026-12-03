import { z } from 'zod'
import { requireAuth } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { isIsoDate } from '../../../../shared/utils/quote'
import { mergeWeights } from '../../../../shared/utils/staySuggest'

/**
 * POST /api/admin/suggestions/preview — sys-admins only (#216). Ranks the
 * stays for a trip with the saved points, or with points being tried that
 * aren't saved yet, and returns every option's score and where it came from.
 * Changes nothing.
 */
const body = z.object({
  date: z.string().refine(isIsoDate, 'date must be YYYY-MM-DD'),
  nights: z.number().int().min(1).max(14),
  guests: z.number().int().min(1).max(200),
  occasion: z.string().regex(/^[a-z0-9-]{2,60}$/).optional(),
  spend: z.enum(['light', 'middle', 'treat']).optional(),
  feel: z.enum(['quiet', 'lively']).optional(),
  weights: z.record(z.string(), z.number()).optional()
})

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the trip' })
  const { weights, ...trip } = parsed.data
  const w = weights ? mergeWeights({ ...(await getSuggestWeights()), ...weights }) : await getSuggestWeights()
  return { weights: w, ...(await stayOptions(trip, w, { limit: 20, withScore: true })) }
})
