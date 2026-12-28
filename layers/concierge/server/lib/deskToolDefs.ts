import { AI_DESKS, AI_TOOLS, isAiTool, type AiDeskId } from '../../shared/utils/aiDesks'
import { CONCIERGE_LIMITS, conciergeWhatsAppTools, type ConciergeToolDef } from '../../shared/utils/concierge'

/**
 * The staff desks' tools (#1093, D435): the concierge's reading ones, so
 * every price, day and place comes from the quote engine and what is on sale
 * (D249), and `open_task`, which leaves something for a person. A feature
 * that needs another adds it here, to the desk's list (`aiDesks.ts`) and to
 * `staffDeskExec()` (`deskTools.ts`).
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
/** Those that only read: all a call may have when it carries someone else's words (#1116, D437) */
export const staffReadingTools = (desk: AiDeskId) => staffDeskTools(desk).filter(t => isAiTool(t.name) && AI_TOOLS[t.name].effect === 'reads')
