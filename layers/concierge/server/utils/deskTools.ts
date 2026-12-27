import { AI_DESKS, isAiTool, type AiDeskId } from '../../shared/utils/aiDesks'
import { CONCIERGE_LIMITS, conciergeWhatsAppTools, type ConciergeToolDef } from '../../shared/utils/concierge'
import { runConciergeTool, type ToolContext } from './conciergeTools'
import { leaveTask } from './deskTasks'

/**
 * The staff desks' tools (#1093, D435): the concierge's reading ones, so
 * every price, day and place comes from the quote engine and what is on sale
 * (D249), and `open_task`, which leaves something for a person. A feature
 * that needs another adds it here and to the desk's list (`aiDesks.ts`).
 */
const OPEN_TASK: ConciergeToolDef = {
  name: 'open_task',
  description: 'Leaves a task for a person on the team: something only they may do, or that needs their eyes. Nothing else happens until they act.',
  parameters: { type: 'object', properties: { title: { type: 'string', description: 'What to do, in a few words' }, note: { type: 'string', description: 'What they need to know, in one to three sentences. No names, phone numbers or emails.' } }, required: ['title'] }
}

/** The definitions of every tool on a staff desk's list. A price names its occasion, as on WhatsApp: there is no plan on a screen */
export function staffDeskTools(desk: AiDeskId): ConciergeToolDef[] {
  return [...conciergeWhatsAppTools(CONCIERGE_LIMITS.availabilityDays), OPEN_TASK].filter(t => isAiTool(t.name) && AI_DESKS[desk].tools[t.name] !== undefined)
}

/** Runs one for a staff desk. Never throws: a refusal is words the model reads */
export function staffDeskExec(desk: AiDeskId, o: { origin: string, today: string }) {
  const ctx: ToolContext = { theme: { slug: '', name: '' }, origin: o.origin, plan: { date: o.today, guests: 2, stops: [] }, effects: {}, availabilityDays: CONCIERGE_LIMITS.availabilityDays, channel: 'whatsapp' }
  return async (name: string, args: Record<string, unknown>): Promise<string> => {
    if (name !== 'open_task') return runConciergeTool(name, args, ctx)
    const title = typeof args.title === 'string' ? args.title.trim() : ''
    if (!title) return JSON.stringify({ refused: 'A task needs a title.' })
    const id = await leaveTask({ desk, why: 'drafted', title, note: typeof args.note === 'string' ? args.note : undefined })
    return JSON.stringify(id ? { left: 'A person will see it in System → AI desks.' } : { refused: 'The task could not be kept just now.' })
  }
}
