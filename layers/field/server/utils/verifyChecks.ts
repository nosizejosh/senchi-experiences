import { Buffer } from 'node:buffer'
import { and, eq, ne } from 'drizzle-orm'
import { fieldPhoto, file } from '~~/server/database/schema'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { addPartnerCheck } from '../../../catalogue/server/utils/partnerChecks'
import { clearPublicCaches } from '../../../catalogue/server/utils/publicCache'
import { CHECK_KINDS } from '../../../catalogue/shared/utils/trust'
import { readFieldPhoto } from '../../../files/server/utils/fieldPhoto'
import { keepOrgFile } from '../../../files/server/utils/orgFiles'
import { sniffFileType } from '../../../files/shared/utils/orgFiles'
import { paperCheck, type PackPaper } from '../../shared/utils/packReadingPapers'
import { VERIFY_RULES } from '../../shared/utils/verifyRules'
import type { FieldTx } from './prospects'
import { act } from './verify'
import { checkFacts, checksHome } from './verifyRead'

/**
 * A paper confirmed on a pack becomes the partner's check (#1346, D166), so
 * nobody types it a second time: once the pack is a product under an
 * agreement, one tap a paper copies its photo into that host's own Files and
 * records the kind and the last day a person confirmed (D489), seen on the day
 * of the test in person. Nothing is recorded by itself, and never by whoever
 * brought the partner. docs/code/78-verify-and-test.md
 */
type Round = Parameters<typeof checkFacts>[0] & { productId: string | null, prospectId: string }

export async function recordPaper(by: string, id: string, photoId: string, /** When what the page showed was confirmed */ seen: string) {
  if ((await rulesNow(VERIFY_RULES)).papersKept !== 'on') throw createError({ statusCode: 409, statusMessage: 'Papers aren\'t written down here now. It is a setting under Packs to check.' })
  /** Looked at before the copy is made and again as it is written down: both under the pack's lock */
  const look = async (tx: FieldTx, r: Round) => {
    const [p] = await tx.select().from(fieldPhoto).where(and(eq(fieldPhoto.id, photoId), eq(fieldPhoto.prospectId, r.prospectId), ne(fieldPhoto.kind, 'photo'))).limit(1)
    if (!p) throw createError({ statusCode: 404, statusMessage: 'That photo isn\'t in the pack any more. Reload the page.' })
    const at = await checksHome(tx, r.productId)
    if (!at) throw createError({ statusCode: 409, statusMessage: 'Its product has no partner\'s agreement to keep a check under.' })
    if ((p.confirmedAt?.toISOString() ?? null) !== seen) throw createError({ statusCode: 409, statusMessage: 'Somebody wrote this one down meanwhile. This is what it says now.', data: { reason: 'moved' } })
    const paper = p.paper as PackPaper
    const now = paperCheck({ paper, expiresOn: p.expiresOn, hostMayKeep: p.hostMayKeep }, checkFacts(r, at.onFile, ghanaToday()))
    if (now?.state === 'recorded') throw createError({ statusCode: 409, statusMessage: 'It is on the partner\'s page already.', data: { reason: 'moved' } })
    if (now?.state !== 'offered' || paper === 'other') throw createError({ statusCode: 422, statusMessage: now?.state === 'not' ? now.why : 'Another paper isn\'t one of the partner checks.' })
    return { photo: p, deal: at.deal, check: { kind: paper, expiresOn: p.expiresOn!, checkedOn: r.testedOn! } }
  }
  const first = await act(by, id, ['passed'], (tx, { r }) => look(tx, r))
  // Read and copied with nothing locked
  const bytes = await readFieldPhoto(first.photo)
  const type = bytes && sniffFileType(bytes)
  if (!bytes || !type) throw createError({ statusCode: 409, statusMessage: 'The photo isn\'t in the store. Ask the scout for it again.' })
  const copy = await keepOrgFile({ organizationId: first.deal.hostId, bytes: Buffer.from(bytes), type, name: `${CHECK_KINDS[first.check.kind].label}, ${first.deal.partner}.${type.split('/')[1]}`, uploadedBy: by })
  try {
    await act(by, id, ['passed'], async (tx, { r }) => {
      const { deal, check } = await look(tx, r)
      if (deal.hostId !== first.deal.hostId) throw createError({ statusCode: 409, statusMessage: 'Its agreement changed meanwhile. Reload the page.', data: { reason: 'moved' } })
      await tx.insert(file).values(copy.row)
      await trace({ action: 'org_upload', userId: by, subject: { type: 'file', id: copy.row.id }, facts: { org: deal.host, type, size: copy.row.size } }, tx)
      await addPartnerCheck({ ...check, hostId: deal.hostId, host: deal.host!, partnershipId: deal.id, partnerId: deal.partnerId, fileId: copy.row.id, note: null, by }, tx)
      await trace({ action: 'prospect.paper_recorded', userId: by, subject: { type: 'field_prospect', id: r.prospectId }, facts: { photo: photoId, kind: first.photo.kind, item: deal.id } }, tx)
    })
  }
  catch (e) {
    await copy.undo()
    throw e
  }
  // Guests may read its line from now on (#177)
  await clearPublicCaches()
  return { ok: true }
}
