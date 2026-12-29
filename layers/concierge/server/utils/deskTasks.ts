import { createHash } from 'node:crypto'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { aiDeskTask } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { AI_DESK_KEEPS, type AiDeskId, type AiRefusal } from '../../shared/utils/aiDesks'
import { scrubContact } from '../../shared/utils/concierge'
import { trace } from '../../../activity/server/utils/trace'

/**
 * Work a desk leaves for a person (#1093, D435): what it couldn't do, and
 * what it was told to pass on. Shown in System → AI desks until someone marks
 * it done. Titles and notes are kept without phone numbers, emails or codes.
 */
export interface LeftTask {
  desk: AiDeskId
  why: AiRefusal | 'failed' | 'drafted'
  title: string
  note?: string
  about?: { type: string, id: string }
}

const cut = (s: string, n: number) => scrubContact(s).text.trim().slice(0, n)

/** Leaves a task, or counts it again when the same one is still waiting. Never throws: a task not kept is one line in the log, and the work it is about goes on */
export async function leaveTask(t: LeftTask): Promise<string | null> {
  const title = cut(t.title, AI_DESK_KEEPS.titleChars)
  const note = t.note ? cut(t.note, AI_DESK_KEEPS.noteChars) || null : null
  // Two drafts with one title are two tasks; the same refusal of the same work is one
  const workKey = createHash('sha256').update(JSON.stringify([t.desk, t.why, title, t.about ?? null, t.why === 'drafted' ? note : null])).digest('hex')
  try {
    const [row] = await getAdminDB().insert(aiDeskTask).values({ desk: t.desk, workKey, why: t.why, title, note, subjectType: t.about?.type ?? null, subjectId: t.about?.id ?? null })
      .onConflictDoUpdate({ target: aiDeskTask.workKey, targetWhere: sql`${aiDeskTask.doneAt} is null`, set: { times: sql`${aiDeskTask.times} + 1`, lastAt: new Date() } })
      .returning({ id: aiDeskTask.id, times: aiDeskTask.times })
    // Its beginning is in the event log as its end is (`ai.task_done`): which desk, which task and why, never its words (D402)
    if (row?.times === 1) await trace({ action: 'ai.task_left', kind: 'system', level: 'platform', subject: { type: 'ai_desk', id: t.desk }, facts: { desk: t.desk, item: row.id, reason: t.why } })
    return row?.id ?? null
  }
  catch (e) {
    // The database's code alone: its message can quote the row
    console.error(`[ai] task not kept: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`)
    return null
  }
}

/** What waits for a person at one desk, newest first */
export const waitingTasks = (desk: AiDeskId) => getAdminDB().select().from(aiDeskTask)
  .where(and(eq(aiDeskTask.desk, desk), isNull(aiDeskTask.doneAt))).orderBy(desc(aiDeskTask.lastAt)).limit(AI_DESK_KEEPS.tasksShown)
export const waitingCounts = async () => Object.fromEntries((await getAdminDB().select({ desk: aiDeskTask.desk, n: sql<number>`count(*)::int` }).from(aiDeskTask).where(isNull(aiDeskTask.doneAt)).groupBy(aiDeskTask.desk)).map(r => [r.desk, r.n]))

/** Marks one done; false when it wasn't waiting */
export async function finishTask(id: string, userId: string): Promise<{ desk: string } | null> {
  const [row] = await getAdminDB().update(aiDeskTask).set({ doneAt: new Date(), doneBy: userId }).where(and(eq(aiDeskTask.id, id), isNull(aiDeskTask.doneAt))).returning({ desk: aiDeskTask.desk })
  return row ?? null
}

/** Done tasks go after their days; the concierge's daily job calls this */
export async function deleteOldTasks() {
  const gone = await getAdminDB().delete(aiDeskTask).where(sql`${aiDeskTask.doneAt} < now() - make_interval(days => ${AI_DESK_KEEPS.doneDays})`).returning({ id: aiDeskTask.id })
  return { deleted: gone.length }
}
