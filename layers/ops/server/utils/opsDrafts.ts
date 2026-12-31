import { and, desc, eq, lt, ne, sql } from 'drizzle-orm'
import { opsDraft, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { AI_DESKS, type AiDeskId } from '../../../concierge/shared/utils/aiDesks'
import { OPS_RULES } from '../../shared/utils/opsRules'
import type { OpsDraftKind } from '../../shared/utils/opsTools'

/**
 * What people do with the drafts desks left (#1092, D497). Nothing here sends
 * or publishes one: a person copies it, and says it was used or drops it. The
 * one place that makes a draft is `layers/ops/server/ops/leave.ts`.
 */
export const OPS_TIDY_QUEUE = 'ops.tidy'
/** The most the page shows, and so the most that may wait */
export const DRAFTS_SHOWN = 50

export async function listOpsDrafts() {
  const db = getAdminDB()
  const [rows, [n]] = await Promise.all([
    db.select({ id: opsDraft.id, desk: opsDraft.desk, kind: opsDraft.kind, title: opsDraft.title, body: opsDraft.body, sourceUrl: opsDraft.sourceUrl, status: opsDraft.status, createdAt: opsDraft.createdAt, doneAt: opsDraft.doneAt, doneBy: userTable.name })
      .from(opsDraft).leftJoin(userTable, eq(userTable.id, opsDraft.doneBy)).orderBy(sql`${opsDraft.status} <> 'waiting'`, desc(opsDraft.createdAt)).limit(DRAFTS_SHOWN),
    db.select({ n: sql<number>`count(*)::int` }).from(opsDraft).where(eq(opsDraft.status, 'waiting'))
  ])
  return {
    waiting: n!.n,
    drafts: rows.map(d => ({ ...d, kind: d.kind as OpsDraftKind, deskName: AI_DESKS[d.desk as AiDeskId]?.name ?? d.desk, createdAt: d.createdAt.toISOString(), doneAt: d.doneAt?.toISOString() ?? null }))
  }
}

/** Used or dropped, once */
export async function finishOpsDraft(by: string, id: string, as: 'used' | 'dropped') {
  return await getAdminDB().transaction(async (tx) => {
    const [row] = await tx.update(opsDraft).set({ status: as, doneAt: new Date(), doneBy: by }).where(and(eq(opsDraft.id, id), eq(opsDraft.status, 'waiting'))).returning({ desk: opsDraft.desk })
    if (!row) throw createError({ statusCode: 409, statusMessage: 'Somebody has seen to that one already. Reload the page.' })
    await trace({ action: as === 'used' ? 'ops.draft_used' : 'ops.draft_dropped', level: 'platform', userId: by, subject: { type: 'ops_draft', id }, facts: { desk: row.desk } }, tx)
    return { ok: true }
  })
}

/** Used and dropped ones go after their days; one that waits stays until somebody says */
export async function clearOpsDrafts() {
  const { keepDays } = await rulesNow(OPS_RULES)
  const gone = await getAdminDB().delete(opsDraft).where(and(ne(opsDraft.status, 'waiting'), lt(opsDraft.doneAt, sql`now() - make_interval(days => ${keepDays})`))).returning({ id: opsDraft.id })
  return { deleted: gone.length }
}
