import type { AiDeskId } from '../../shared/utils/aiDesks'
import { CONCIERGE_LIMITS } from '../../shared/utils/concierge'
import { runConciergeTool, type ToolContext } from './conciergeTools'
import { leaveTask } from './deskTasks'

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
