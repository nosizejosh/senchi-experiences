import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { allowRequest } from '~~/server/utils/rateLimit'
import { siteBrand } from '../../../../../../themes/shared/utils/siteBrand'
import { AI_DESKS, AI_REFUSALS, isAiDesk } from '../../../../../shared/utils/aiDesks'
import { scrubContact } from '../../../../../shared/utils/concierge'
import { askDesk } from '../../../../utils/aiGateway'
import { staffDeskTools, staffReadingTools } from '../../../../lib/deskToolDefs'
import { staffDeskExec } from '../../../../utils/deskTools'
import type { DeskPromptId } from '../../../../prompts/index'

const body = z.object({ message: z.string().trim().min(1).max(1000), read: z.string().trim().max(6000).optional() })

/**
 * POST /api/admin/ai-desks/:desk/try — sys-admins only (#1093, D435): asks a
 * staff desk something through the same gateway its features will use, so its
 * switch, cap, tools and tasks can be seen working before one does. The words
 * go without phone numbers, emails or codes, the cost counts against the
 * desk's cap, and nothing is kept but a task it leaves. `read` is a page or a
 * message by someone else, for it to read.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireSysAdmin(event)
  const desk = getRouterParam(event, 'desk')
  if (!isAiDesk(desk) || AI_DESKS[desk].runs !== 'desk') throw createError({ statusCode: 404, statusMessage: 'No such desk' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Write what to ask, up to 1,000 characters, and up to 6,000 for it to read.' })
  if (!allowRequest(`ai-desk-try:${admin.id}`, 10, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many questions. Wait a minute.' })
  const today = new Date().toISOString().slice(0, 10)
  const origin = String(useRuntimeConfig().public.baseURL || getRequestURL(event).origin).replace(/\/$/, '')
  // Someone else's words go as content, and then the desk only reads (D437)
  const outside = b.data.read ? [{ what: 'something your colleague pasted', text: b.data.read }] : undefined
  const tools = outside ? staffReadingTools(desk) : staffDeskTools(desk)
  try {
    const r = await askDesk({
      desk,
      prompt: `${desk}.desk` as DeskPromptId,
      context: { siteName: siteBrand().name, today },
      history: [{ role: 'user', text: scrubContact(b.data.message).text }],
      tools,
      outside,
      exec: staffDeskExec(desk, { origin, today })
    })
    if (r.refused) return { refused: AI_REFUSALS[r.refused], kept: !!r.task }
    return { reply: r.reply, kept: !!r.task, used: [...new Set(r.steps.map(s => s.tool))].filter(t => tools.some(x => x.name === t)) }
  }
  catch (e) {
    console.error(`[ai] try failed: ${String((e as Error)?.message ?? e).split('\n')[0]!.slice(0, 160)}`)
    return { reply: null, kept: !!(e as { task?: string | null })?.task, used: [] }
  }
})
