import { eq, sql } from 'drizzle-orm'
import { booking, groupMember, groupTraveller } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { eraAt } from '../../../shared/shared/utils/ruleSettings'
import { askDesk, deskState } from '../../../concierge/server/utils/aiGateway'
import type { ModelMessage } from '../../../concierge/server/utils/conciergeModels'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { deskReply, deskReplyProblem, replyAgain, replyAsk } from '../../shared/utils/reviewReplyDesk'
import type { replyEras, Unanswered } from './reviewReplyRead'

/**
 * The Growth desk's draft of a reply (#1361, D541): the one place of the
 * replies that asks a model, through the gateway. It gets what the guest wrote
 * as somebody else's words, with no tool and no name we know. Whatever stops
 * it, the answer is null and our own words are used, so nobody waits for a
 * model and nothing is left for a person but the approval there always was.
 */

/** One turn of the job: the desk isn't asked again after it couldn't, nor once it has had this long, well inside the job's own ten minutes */
const A_TURN_MS = 240_000
export interface DeskTurn { until: number, stopped: boolean }
export const deskTurn = (): DeskTurn => ({ until: Date.now() + A_TURN_MS, stopped: false })

/** Everyone we know by name on that trip: whoever booked it, and the people of its plan */
async function namesOf(bookingId: string): Promise<string[]> {
  const db = getAdminDB()
  const [b] = await db.select({ name: booking.contactName, plan: booking.groupPlanId }).from(booking).where(eq(booking.id, bookingId)).limit(1)
  const plan = b?.plan ? await Promise.all([db.select({ name: groupMember.firstName }).from(groupMember).where(eq(groupMember.groupId, b.plan)), db.select({ name: groupTraveller.firstName }).from(groupTraveller).where(eq(groupTraveller.groupId, b.plan)), db.execute(sql`select surprise->>'forName' as name from group_plan where id = ${b.plan}::uuid`).then(r => r.rows as Array<{ name: string | null }>)]) : []
  return [...new Set([b?.name, ...plan.flat().map(r => r.name)].filter((n): n is string => !!n && n !== 'Guest'))]
}

export async function deskDraft(theirs: Unanswered[], eras: Awaited<ReturnType<typeof replyEras>>, turn: DeskTurn): Promise<string | null> {
  // The setting says so now, and did when each was written: what came before was written under a notice that didn't say so (D267)
  if (turn.stopped || Date.now() > turn.until || ![new Date(), ...theirs.map(t => t.wordsAt)].every(at => eraAt(eras, at).writer === 'desk')) return null
  try {
    if (!(await deskState('growth')).on) {
      turn.stopped = true
      return null
    }
    const rated = theirs.map(t => ({ name: t.product, stars: t.stars, words: t.words }))
    const names = await namesOf(theirs[0]!.bookingId)
    const ask = replyAsk(rated, names)
    const history: ModelMessage[] = [{ role: 'user', text: ask.question }]
    for (let go = 0; go < 2; go++) {
      const r = await askDesk({
        desk: 'growth', prompt: 'growth.reply', context: { siteName: siteBrand().name, today: new Date().toISOString().slice(0, 10) },
        history, outside: [{ what: 'something your colleague pasted', text: ask.theirs }], tools: [], exec: async () => '',
        // Our own words are the other way on: no task beside the approval
        otherwise: true
      })
      if (r.refused || !r.reply) {
        turn.stopped = !!r.refused
        return null
      }
      const problem = deskReplyProblem(r.reply, rated, names)
      if (!problem) return deskReply(r.reply, siteBrand().name)
      history.push({ role: 'assistant', text: r.reply, toolCalls: [] }, { role: 'user', text: replyAgain(problem) })
    }
  }
  catch (e) {
    turn.stopped = true
    // The provider's words can quote a request back: its name alone
    console.error(`[review-replies] the desk gave no draft: ${(e as Error)?.name}`)
  }
  return null
}
