import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { fieldPhoto, fieldVerify, organization, partnerCheck, partnership, product, user } from '~~/server/database/schema'
import { checkStatus } from '../../../catalogue/shared/utils/trust'
import { PACK_PAPERS, paperCheck, paperLooks, type PackPaper, type PaperFacts, type PaperRead } from '../../shared/utils/packReadingPapers'
import type { FieldPhotoKind } from '../../shared/utils/packs'
import { backWords, type ScoutCheck, type TestAnswer, type TestKey, type VerifyStage } from '../../shared/utils/verify'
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

/** The agreement its product is sold under, and the checks that host keeps for the partner now; null without one */
export async function checksHome(db: Pick<FieldTx, 'select'>, productId: string | null) {
  if (!productId) return null
  const [host, partner] = [alias(organization, 'check_host'), alias(organization, 'check_partner')]
  const [deal] = await db.select({ id: partnership.id, hostId: partnership.hostOrganizationId, host: host.slug, partnerId: partnership.partnerOrganizationId, partner: partner.name }).from(product)
    .innerJoin(partnership, eq(partnership.id, product.partnershipId)).innerJoin(host, eq(host.id, partnership.hostOrganizationId)).innerJoin(partner, eq(partner.id, partnership.partnerOrganizationId)).where(eq(product.id, productId)).limit(1)
  if (!deal) return null
  const onFile = await db.select({ kind: partnerCheck.kind, expiresOn: partnerCheck.expiresOn, checkedOn: partnerCheck.checkedOn }).from(partnerCheck)
    .where(and(eq(partnerCheck.organizationId, deal.hostId), eq(partnerCheck.partnerOrganizationId, deal.partnerId), isNull(partnerCheck.archivedAt))).orderBy(desc(partnerCheck.createdAt))
  return { deal, onFile }
}
/** What is said of each confirmed paper: that it can be recorded, that it is, or why not */
export const checkFacts = (r: { testedOn: string | null, answers: unknown }, onFile: PaperFacts['onFile'], today: string): PaperFacts => ({ testedOn: r.testedOn, sawPapers: (r.answers as Partial<Record<TestKey, TestAnswer>> | null)?.papers === 'yes', onFile, today })

/** The photos of papers a pack came with, what the Supply desk read off each, and what a person confirmed (#1104, D489) */
export async function papersOf(prospectId: string, warnDays: number, today: string, db: Pick<FieldTx, 'select'>, /** Once it is a product under an agreement: what a paper needs to be the partner's check (#1346) */ facts: PaperFacts | null = null) {
  const rows = await db.select({ p: fieldPhoto, by: user.name }).from(fieldPhoto).leftJoin(user, eq(user.id, fieldPhoto.confirmedBy))
    .where(and(eq(fieldPhoto.prospectId, prospectId), ne(fieldPhoto.kind, 'photo'))).orderBy(asc(fieldPhoto.createdAt), asc(fieldPhoto.id))
  return rows.map(({ p, by }) => {
    const reading = p.reading as PaperRead | null
    return {
      id: p.id, kind: p.kind as Exclude<FieldPhotoKind, 'photo'>, deskMayRead: p.deskMayRead,
      reading: reading && { ...reading, mind: paperLooks(reading, p.kind as FieldPhotoKind, today) },
      confirmed: p.confirmedAt && { paper: p.paper as PackPaper, expiresOn: p.expiresOn, status: checkStatus(p.expiresOn, today, warnDays), at: p.confirmedAt.toISOString(), by },
      check: facts && p.confirmedAt ? paperCheck({ paper: p.paper as PackPaper, expiresOn: p.expiresOn, hostMayKeep: p.hostMayKeep }, facts) : null
    }
  })
}

/** The same for the business's own copy: what the AI read off its papers and what we wrote down, never who did */
export async function papersHeld(prospectId: string, db: Pick<FieldTx, 'select'>) {
  return (await db.select({ reading: fieldPhoto.reading, readAt: fieldPhoto.readAt, paper: fieldPhoto.paper, expiresOn: fieldPhoto.expiresOn, confirmedAt: fieldPhoto.confirmedAt }).from(fieldPhoto)
    .where(and(eq(fieldPhoto.prospectId, prospectId), or(isNotNull(fieldPhoto.confirmedAt), isNotNull(fieldPhoto.readAt)))).orderBy(asc(fieldPhoto.createdAt), asc(fieldPhoto.id)))
    .map(({ reading: r, readAt, paper, expiresOn, confirmedAt }) => {
      const read = r as PaperRead | null
      return { readByAi: read && { paper: read.paper && PACK_PAPERS[read.paper], expiresOn: read.expiresOn, readAt }, confirmed: confirmedAt && { paper: PACK_PAPERS[paper as PackPaper], expiresOn, confirmedAt } }
    })
}
