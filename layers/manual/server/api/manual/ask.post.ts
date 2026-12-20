import { z } from '../../../../shared/app/utils/zod'
import { ASK_HELP_LIMITS } from '../../../shared/utils/askHelp'
import { askHelp } from '../../utils/askHelpService'

const body = z.object({ question: z.string().trim().min(3).max(ASK_HELP_LIMITS.questionChars) })

/**
 * POST /api/manual/ask (#666, D269): one question to Ask Help. Signed out
 * 401; off (switch, key or role) `{ ended: 'off' }`; the cap, the day's
 * limit or a provider error a fixed line. Otherwise the steps from the
 * manual with the sections they came from, or "the manual doesn't cover
 * that". Only the question (contact details taken out) and sections the
 * caller may read go to the model.
 */
export default defineEventHandler(async (event) => {
  // Who is asking, first (D27): signed out is 401 before anything else is read
  const readers = await manualReaders(event)
  setHeader(event, 'cache-control', 'no-store')
  // Spends 82Brands' money: only from this site's own pages (a browser on another site sends its own Origin)
  const origin = getRequestHeader(event, 'origin')
  if (origin !== getRequestURL(event).origin && origin !== String(useRuntimeConfig().public.baseURL || '').replace(/\/$/, '')) throw createError({ statusCode: 403, statusMessage: 'Ask from Help on this site' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: `Ask a question of 3 to ${ASK_HELP_LIMITS.questionChars} characters.` })
  return askHelp(event, readers, parsed.data.question)
})
