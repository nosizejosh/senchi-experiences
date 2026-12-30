import { and, count, eq, inArray, isNull } from 'drizzle-orm'
import { correctiveAction, correctiveReview, organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { is, type Worked } from '../../shared/measures/sums'
import { clockName, clocksOf, CORRECTIVE_STEPS, dueAt, isLate, isOpen, type CorrectiveStep } from '../../shared/utils/correctiveAction'
import { ruleLimits } from './rulebook'

/**
 * R37's measure (#1126, D478) and what the control room says of the
 * corrective actions, read each hour and at once after a change. Kept apart
 * from the records so that the measures and the control room lean on neither.
 *
 * '' is how many run late now, `late_<clock>` at which step, `open` how many
 * wait for somebody, and `recurred` how many of those not over yet have come
 * back at least once.
 */
/** Every record that isn't over, with what its clock says now */
export async function correctiveLive(now = new Date()) {
  const [rows, limits] = await Promise.all([
    getAdminDB().select().from(correctiveAction).innerJoin(organization, eq(organization.id, correctiveAction.organizationId))
      .where(and(eq(organization.isPlatform, true), inArray(correctiveAction.step, ['contain', 'cause', 'correct', 'prevent', 'check']))).orderBy(correctiveAction.number),
    ruleLimits('R37')
  ])
  const clocks = clocksOf(limits)
  return rows.map(({ corrective_action: a }) => ({ ...a, due: dueAt(a, clocks), late: isLate(a, clocks, now) }))
}

export async function correctiveParts(): Promise<Worked[]> {
  const live = await correctiveLive()
  const late = live.filter(a => a.late)
  return [
    is('', 'count', late.length),
    is('open', 'count', live.filter(a => isOpen(a.step)).length),
    is('recurred', 'count', live.filter(a => a.round > 1).length),
    ...(['contain', 'cause', 'close', 'check'] as const).map(c => is(`late_${c}`, 'count', late.filter(a => clockName(a.step) === c).length))
  ]
}

const PAGE = '/admin/82brands/system/corrective-actions'
/** The records behind one of R37's figures, for the control room */
export async function correctiveBehind(part: string): Promise<{ title: string, rows: Array<{ label: string, note: string, pesewas: null, to: string }> }> {
  const live = await correctiveLive()
  const clock = part.startsWith('late_') ? part.slice('late_'.length) : null
  const mine = live.filter(a => part === 'open' ? isOpen(a.step) : part === 'recurred' ? a.round > 1 : a.late && (!clock || clockName(a.step) === clock))
  return {
    title: part === 'open' ? 'Open' : part === 'recurred' ? 'Came back after they were closed' : 'Running late',
    rows: mine.map(a => ({ label: `#${a.number} · ${a.title}`, note: `${CORRECTIVE_STEPS[a.step as CorrectiveStep].label}${a.due ? `, by ${a.due.toISOString().slice(0, 16).replace('T', ' ')}` : ''}`, pesewas: null, to: `${PAGE}?open=${a.number}` }))
  }
}

/** What waits for somebody, in a line for R37's tile; null when nothing does */
export async function correctiveWaiting(): Promise<string | null> {
  const [live, [reviews]] = await Promise.all([
    correctiveLive(),
    getAdminDB().select({ n: count() }).from(correctiveReview).innerJoin(organization, eq(organization.id, correctiveReview.organizationId)).where(and(eq(organization.isPlatform, true), isNull(correctiveReview.doneAt)))
  ])
  const n = (f: (a: typeof live[number]) => boolean) => live.filter(f).length
  const [open, late, back, ask, causes] = [n(a => isOpen(a.step)), n(a => a.late), n(a => a.round > 1), n(a => a.step === 'check' && !!a.askedAt), reviews!.n]
  if (!open && !late && !back && !ask && !causes) return null
  return [`${open} open`, `${late} late`, `${back} came back`, ask ? `${ask} to check` : '', causes ? `${causes} ${causes === 1 ? 'cause' : 'causes'} to look at` : ''].filter(Boolean).join(', ')
}
