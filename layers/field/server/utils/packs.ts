import type { Buffer } from 'node:buffer'
import { and, eq } from 'drizzle-orm'
import { fieldPack, fieldPhoto, fieldProspect } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { drawFieldPhoto, storeFieldPhoto } from '../../../files/server/utils/fieldPhoto'
import { PACK_RULES, type PackRules } from '../../shared/utils/packRules'
import { checkPack, clashes, emptyPack, PACK_LIMITS, packItems, sameAnswer, type FieldPhotoKind, type PackField } from '../../shared/utils/packs'
import type { ProspectView } from '../../shared/utils/scouts'
import { queueCopies } from './photoCopies'
import { checksFor } from './verifyRead'
import { noProspect, ownProspect, oneProspect, packView, scoutRefusal, type ScoutMe, type FieldTx } from './prospects'

/**
 * A prospect's pack and its photos (#1103, D444). Written by its scout alone,
 * one thing at a time for a prospect (its row is locked first), and only
 * until it is sent. Prices, names and what a licence says stay in these
 * tables: events hold which answer changed, never what it says.
 */
async function theirs(tx: FieldTx, me: ScoutMe, id: string) {
  const [p] = await tx.select().from(fieldProspect).where(ownProspect(me, id)).for('update').limit(1)
  if (!p) throw await noProspect(me, id, tx)
  const [pack] = await tx.select().from(fieldPack).where(eq(fieldPack.prospectId, id)).limit(1)
  return { p, pack }
}
/** Sent, so it stays as it is: until they take it back, or for good once it passed (#1106) */
async function sentRefusal(tx: FieldTx, id: string) {
  return (await checksFor([id], tx)).get(id)?.stage === 'passed'
    ? scoutRefusal(409, 'We tried it and it passed, so it can\'t be changed here. If something is different now, tell us.', { reason: 'passed' })
    : scoutRefusal(409, 'You\'ve sent this pack. Take it back to change it.', { reason: 'sent' })
}

/** Changes some answers. An answer another phone changed meanwhile is refused with what it is now (`clashes()`) */
export async function changePack(me: ScoutMe, id: string, change: Partial<Record<PackField, unknown>>, was: Partial<Record<PackField, unknown>>): Promise<ProspectView> {
  const checked = checkPack(change)
  if ('problem' in checked) throw scoutRefusal(422, checked.problem, { reason: 'check' })
  return await getAdminDB().transaction(async (tx) => {
    const { p, pack } = await theirs(tx, me, id)
    const now = pack ? packView(pack) : emptyPack(p.category)
    const set = checked.fields
    const changed = (Object.keys(set) as PackField[]).filter(k => !sameAnswer(now[k], set[k]))
    if (!changed.length && pack) return await oneProspect(me, id, tx)
    if (now.status === 'submitted') throw await sentRefusal(tx, id)
    const clash = clashes({ ...now }, Object.fromEntries(changed.map(k => [k, set[k]])), was)
    if (clash.length) throw scoutRefusal(409, 'This changed since you opened it.', { reason: 'changed', now: Object.fromEntries(clash.map(k => [k, now[k as PackField]])) })
    const { meeting, status: _s, submittedAt: _at, ...rest } = { ...now, ...set }
    const row = { ...rest, meetingLat: meeting?.lat ?? null, meetingLng: meeting?.lng ?? null }
    if (pack) await tx.update(fieldPack).set(row).where(eq(fieldPack.id, pack.id))
    else await tx.insert(fieldPack).values({ ...row, organizationId: me.orgId, prospectId: id })
    await trace({ action: 'prospect.pack_changed', subject: { type: 'field_prospect', id }, userId: me.userId, change: changed.map(field => ({ field, before: '-', after: '-' })) }, tx)
    return await oneProspect(me, id, tx)
  })
}

/** Sends the pack to us, once everything the settings ask for is in it: the same list the phone's meter shows */
export async function sendPack(me: ScoutMe, id: string, /** The last time we sent it back that they had read; undefined from a phone that doesn't say */ seen?: string | null): Promise<ProspectView> {
  const rules = await rulesNow(PACK_RULES)
  return await getAdminDB().transaction(async (tx) => {
    const { p, pack } = await theirs(tx, me, id)
    if (pack?.status === 'submitted') return await oneProspect(me, id, tx)
    const last = (await checksFor([id], tx)).get(id)
    if (seen !== undefined && last?.stage === 'returned' && last.id !== seen) throw scoutRefusal(409, 'We sent it back before this reached us. Take this off, read why on the pack, then send it again.', { reason: 'returned' })
    const photos = (await tx.select({ kind: fieldPhoto.kind, isGate: fieldPhoto.isGate }).from(fieldPhoto).where(eq(fieldPhoto.prospectId, id))).map(p => ({ kind: p.isGate ? 'gate' : p.kind }))
    const missing = packItems(pack ? packView(pack) : emptyPack(p.category), photos as Array<{ kind: FieldPhotoKind }>, rules).filter(i => i.needed && !i.done)
    if (missing.length || !pack) throw scoutRefusal(422, `Not ready to send. Still missing: ${missing.map(i => i.label.toLowerCase()).join(', ')}.`, { reason: 'incomplete', missing: missing.map(i => i.key) })
    if (p.status === 'declined') throw scoutRefusal(409, 'They said no. If that changed, log a visit first.', { reason: 'declined' })
    await tx.update(fieldPack).set({ status: 'submitted', submittedAt: new Date() }).where(eq(fieldPack.id, pack.id))
    await trace({ action: 'prospect.pack_sent', subject: { type: 'field_prospect', id }, userId: me.userId, facts: { photos: photos.length } }, tx)
    return await oneProspect(me, id, tx)
  })
}

/** Takes a sent pack back to change it, and out of our queue (the database does that, #1106). One that passed stays: it is what was tried */
export async function takePackBack(me: ScoutMe, id: string): Promise<ProspectView> {
  return await getAdminDB().transaction(async (tx) => {
    const { pack } = await theirs(tx, me, id)
    if (pack?.status === 'submitted') {
      if ((await checksFor([id], tx)).get(id)?.stage === 'passed') throw await sentRefusal(tx, id)
      await tx.update(fieldPack).set({ status: 'draft', submittedAt: null }).where(eq(fieldPack.id, pack.id))
      await trace({ action: 'prospect.pack_taken_back', subject: { type: 'field_prospect', id }, userId: me.userId }, tx)
    }
    return await oneProspect(me, id, tx)
  })
}

export interface PhotoInput { id: string, kind: FieldPhotoKind, takenBy: string | null, /** What its phone's notice said of a paper: that an AI may read it (1, D489), and that the host keeps a copy too (2, #1346) */ told: number }

/** Room for one more, not sent yet, and not there already (true: it is, and nothing is left to do) */
async function roomFor(tx: FieldTx, me: ScoutMe, id: string, photo: PhotoInput, rules: PackRules): Promise<boolean> {
  const { pack } = await theirs(tx, me, id)
  const [there] = await tx.select({ prospectId: fieldPhoto.prospectId }).from(fieldPhoto).where(eq(fieldPhoto.id, photo.id)).limit(1)
  if (there) {
    if (there.prospectId !== id) throw scoutRefusal(409, 'That photo didn\'t save. Add it again.', { reason: 'id' })
    return true
  }
  if (pack?.status === 'submitted') throw await sentRefusal(tx, id)
  // Their gate is one picture, apart from the listing's: another is taken once this one is off (#1307)
  const isGate = photo.kind === 'gate'
  const most = isGate ? 1 : photo.kind === 'photo' ? rules.mostPhotos : rules.mostPapers
  if (await tx.$count(fieldPhoto, and(eq(fieldPhoto.prospectId, id), eq(fieldPhoto.isGate, isGate), eq(fieldPhoto.kind, isGate ? 'photo' : photo.kind))) >= most) throw scoutRefusal(409, `There ${most === 1 ? 'is a photo' : `are ${most} photos`} already, the most there can be. Take one off first.`, { reason: 'many' })
  return false
}

/** Keeps a photo once for each id the phone makes. Drawn and stored outside the lock, so a slow store holds nothing up */
export async function addFieldPhoto(me: ScoutMe, id: string, photo: PhotoInput, read: () => Promise<Buffer>): Promise<ProspectView> {
  const takenBy = photo.takenBy?.replace(/\s+/g, ' ').trim() || null
  if ((takenBy?.length ?? 0) > PACK_LIMITS.takenBy) throw scoutRefusal(422, `Keep who took it under ${PACK_LIMITS.takenBy} characters.`, { reason: 'check' })
  const rules = await rulesNow(PACK_RULES)
  const db = getAdminDB()
  if (await db.transaction(tx => roomFor(tx, me, id, photo, rules))) return await oneProspect(me, id)
  const isPaper = photo.kind === 'licence' || photo.kind === 'insurance'
  const drawn = await drawFieldPhoto(await read())
  // As the database writes them: the copy's place is made of all three
  const at = { organizationId: me.orgId, prospectId: id.toLowerCase(), id: photo.id.toLowerCase() }
  // Refused meanwhile, or the server stopped half way: the copy goes in ten minutes unless its row is there by then
  await queueCopies({ organizationId: at.organizationId, prospectId: at.prospectId, ids: [at.id] }, db, 600)
  await storeFieldPhoto(at, drawn)
  await db.transaction(async (tx) => {
    if (await roomFor(tx, me, id, photo, rules)) return
    await tx.insert(fieldPhoto).values({ ...at, kind: photo.kind === 'gate' ? 'photo' : photo.kind, isGate: photo.kind === 'gate', takenBy, deskMayRead: photo.told >= 1 && isPaper, hostMayKeep: photo.told >= 2 && isPaper })
    await trace({ action: 'prospect.photo_added', subject: { type: 'field_prospect', id }, userId: me.userId, facts: { kind: photo.kind } }, tx)
  })
  return await oneProspect(me, id)
}

/** Takes a photo off: its row, then its copy by a job queued with it. It counts as a change, or taking off the newest photo would bring the day the prospect is deleted forward (#1139) */
export async function removeFieldPhoto(me: ScoutMe, id: string, photoId: string): Promise<ProspectView> {
  await getAdminDB().transaction(async (tx) => {
    const { pack } = await theirs(tx, me, id)
    const [row] = await tx.select().from(fieldPhoto).where(and(eq(fieldPhoto.id, photoId), eq(fieldPhoto.prospectId, id))).limit(1)
    if (!row) return
    if (pack?.status === 'submitted') throw await sentRefusal(tx, id)
    await tx.delete(fieldPhoto).where(eq(fieldPhoto.id, photoId))
    await tx.update(fieldProspect).set({ updatedAt: new Date() }).where(eq(fieldProspect.id, id))
    await queueCopies({ organizationId: row.organizationId, prospectId: id, ids: [row.id] }, tx)
    await trace({ action: 'prospect.photo_removed', subject: { type: 'field_prospect', id }, userId: me.userId, facts: { kind: row.kind } }, tx)
  })
  return await oneProspect(me, id)
}

/** One photo of a prospect of theirs; the same 404 for another scout's, and for none */
export async function photoOf(me: ScoutMe, id: string, photoId: string) {
  const [row] = await getAdminDB().select({ id: fieldPhoto.id, organizationId: fieldPhoto.organizationId, prospectId: fieldPhoto.prospectId }).from(fieldPhoto)
    .innerJoin(fieldProspect, eq(fieldProspect.id, fieldPhoto.prospectId)).where(and(eq(fieldPhoto.id, photoId), ownProspect(me, id))).limit(1)
  if (!row) throw scoutRefusal(404, 'Photo not found')
  return row
}
