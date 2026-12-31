import { desc, eq, inArray } from 'drizzle-orm'
import { fieldVerify } from '~~/server/database/schema'
import { backWords, type ScoutCheck, type VerifyStage } from '../../shared/utils/verify'
import type { FieldTx } from './prospects'

/** Where each pack stands with us (#1106, D456), as its scout reads it: never who called or tested, nor what was written down for ourselves */
export async function checksFor(prospectIds: string[], db: Pick<FieldTx, 'select'>): Promise<Map<string, ScoutCheck>> {
  if (!prospectIds.length) return new Map()
  const rows = await db.select({ id: fieldVerify.id, prospectId: fieldVerify.prospectId, stage: fieldVerify.stage, sentAt: fieldVerify.sentAt, calledAt: fieldVerify.calledAt, endedAt: fieldVerify.endedAt, failed: fieldVerify.failed, note: fieldVerify.failedNote })
    .from(fieldVerify).where(inArray(fieldVerify.prospectId, prospectIds)).orderBy(desc(fieldVerify.sentAt), desc(fieldVerify.createdAt))
  const out = new Map<string, ScoutCheck>()
  for (const r of rows) {
    if (!out.has(r.prospectId)) out.set(r.prospectId, { id: r.id, stage: r.stage as VerifyStage, why: r.stage === 'returned' ? backWords(r.failed) : [], note: r.stage === 'returned' ? r.note : null, at: (r.endedAt ?? r.calledAt ?? r.sentAt).toISOString() })
  }
  return out
}

/** Every call and test of one business, for the person's own copy (Guests and data): what we wrote, never who wrote it */
export async function checksHeld(prospectId: string, db: Pick<FieldTx, 'select'>) {
  return (await db.select({ sentAt: fieldVerify.sentAt, calledAt: fieldVerify.calledAt, testedOn: fieldVerify.testedOn, answers: fieldVerify.answers, testNote: fieldVerify.testNote, failed: fieldVerify.failed, failedNote: fieldVerify.failedNote, draft: fieldVerify.draft, wording: fieldVerify.wording })
    .from(fieldVerify).where(eq(fieldVerify.prospectId, prospectId)).orderBy(desc(fieldVerify.sentAt))).map(({ failed, ...r }) => ({ ...r, why: backWords(failed) }))
}
