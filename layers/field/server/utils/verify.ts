import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { fieldArea, fieldPack, fieldPhoto, fieldProspect, fieldVerify, member, organization, partnerListing, partnership, product, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { isScoutRole } from '~~/server/utils/permissions'
import { onTheTeam } from '~~/server/utils/teamGate'
import { trace } from '../../../activity/server/utils/trace'
import { afterTakenOn, listingMoney, takeOnTested } from '../../../catalogue/server/utils/partnerListings'
import { readFieldPhoto } from '../../../files/server/utils/fieldPhoto'
import { gateRow, isMeetKind, MEET_KINDS, saveGate } from '../../../gates/server/utils/gates'
import { checkGateWords } from '../../../gates/shared/utils/gate'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { askedOf, backWords, CALL_KEYS, callScript, hoursBetween, isPackLate, judgeTest, listingFromPack, middle, packGaps, VERIFY_LIMITS, waitsFrom, whyNotListed, type AskedItem, type CallPoint, type FailedAt, type ListingGiven, type TestAnswer, type TestKey, type VerifyStage, type Waits } from '../../shared/utils/verify'
import { VERIFY_RULES, type VerifyRules } from '../../shared/utils/verifyRules'
import { deskSees, deskState } from '../../../concierge/server/utils/aiGateway'
import { AI_REFUSALS } from '../../../concierge/shared/utils/aiDesks'
import { toLookAt, type ListingDraft } from '../../shared/utils/packReading'
import { photoChoiceProblem, photosOffered, type PhotoChoice } from '../../shared/utils/verifyPhotos'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { LISTING_DESCRIPTION_MIN, LISTING_LIMITS } from '../../../catalogue/shared/utils/partnerListing'
import { atlasCategories, notToSell, photoRights, sameBusiness, tieProduct } from './atlas'
import { packView, prospectRest, type FieldTx } from './prospects'
import { heardBy, toldThem } from './tips'
import { platformOrg } from './scoutAccess'
import { checkFacts, checksHome, papersOf } from './verifyRead'

/**
 * From a sent pack to a product (#1106, D456): the call, the test in person,
 * and the draft product. Sys-admins only: every route asks first. The row is
 * made by the database when a pack is sent. Whoever brought the partner does
 * none of it, refused here and by the table itself. What we write about a
 * partner stays in the table: events hold what came of each check.
 *
 * The prospect's row is locked first, as everything done to a prospect is.
 */
type Row = typeof fieldVerify.$inferSelect
const refuse = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, data })
const today = () => new Date().toISOString().slice(0, 10)
const note = (v: string | null | undefined) => (v ?? '').trim().slice(0, VERIFY_LIMITS.note) || null
/** How far back the middle wait looks, and how many finished ones the page shows */
const WAIT_DAYS = 90
const DONE_SHOWN = 20

const waits = (r: Pick<Row, 'stage' | 'sentAt' | 'calledAt' | 'endedAt' | 'listedAt'>): Waits => ({ stage: r.stage as VerifyStage, sentAt: r.sentAt.toISOString(), calledAt: r.calledAt?.toISOString() ?? null, endedAt: r.endedAt?.toISOString() ?? null, listed: !!r.listedAt })
const scout = alias(user, 'verify_scout')
const tester = alias(user, 'verify_tester')

interface Line { id: string, prospectId: string, name: string, category: string, area: string, scout: string | null, stage: VerifyStage, /** Hours it has waited for us; null when it doesn't */ waiting: number | null, late: boolean, tries: number, testDay: string | null, tester: string | null, saidNo: boolean, endedAt: string | null, listed: boolean }

async function lines(orgId: string, rules: VerifyRules, only: Parameters<typeof and>[0], limit?: number): Promise<Line[]> {
  const now = new Date().toISOString()
  const q = getAdminDB().select({ r: fieldVerify, name: fieldProspect.name, category: fieldProspect.category, status: fieldProspect.status, area: fieldArea.name, scout: scout.name, tester: tester.name }).from(fieldVerify)
    .innerJoin(fieldProspect, eq(fieldProspect.id, fieldVerify.prospectId)).innerJoin(fieldArea, eq(fieldArea.id, fieldProspect.areaId)).leftJoin(scout, eq(scout.id, fieldVerify.scoutId)).leftJoin(tester, eq(tester.id, fieldVerify.testerId))
    .where(and(eq(fieldVerify.organizationId, orgId), only)).orderBy(desc(fieldVerify.endedAt), asc(fieldVerify.sentAt), asc(fieldVerify.id))
  return (await (limit ? q.limit(limit) : q)).map(({ r, status, ...x }) => {
    const w = waits(r)
    const from = waitsFrom(w)
    return { id: r.id, prospectId: r.prospectId, ...x, stage: w.stage, waiting: from ? hoursBetween(from, now) : null, late: isPackLate(w, rules, now), tries: r.tries, testDay: r.testDay, saidNo: status === 'declined', endedAt: w.endedAt, listed: w.listed }
  })
}

/** System → Packs to check: what waits for us, the longest first, and what was finished lately */
export async function verifyOffice() {
  const org = await platformOrg()
  const db = getAdminDB()
  const rules = await rulesNow(VERIFY_RULES)
  const since = new Date(Date.now() - WAIT_DAYS * 86_400_000)
  const [open, done, timed, categories] = [
    await lines(org.id, rules, or(inArray(fieldVerify.stage, ['call', 'test']), and(eq(fieldVerify.stage, 'passed'), isNull(fieldVerify.listedAt)))),
    await lines(org.id, rules, or(inArray(fieldVerify.stage, ['returned', 'taken_back']), and(eq(fieldVerify.stage, 'passed'), isNotNull(fieldVerify.listedAt))), DONE_SHOWN),
    await db.select({ sentAt: fieldVerify.sentAt, calledAt: sql<Date | null>`case when ${fieldVerify.failedAt} = 'call' then ${fieldVerify.endedAt} else ${fieldVerify.calledAt} end`.mapWith(fieldVerify.calledAt), testedAt: fieldVerify.testedAt }).from(fieldVerify).where(and(eq(fieldVerify.organizationId, org.id), or(gte(fieldVerify.calledAt, since), and(eq(fieldVerify.failedAt, 'call'), gte(fieldVerify.endedAt, since))))),
    await atlasCategories(db)
  ]
  return {
    waiting: open.sort((a, b) => Number(b.late) - Number(a.late) || (b.waiting ?? 0) - (a.waiting ?? 0)), done, categories,
    /** The middle wait for each check done in the last 90 days, passed or not, in hours */
    middle: { days: WAIT_DAYS, call: middle(timed.map(t => hoursBetween(t.sentAt.toISOString(), t.calledAt!.toISOString()))), test: middle(timed.filter(t => t.testedAt).map(t => hoursBetween(t.calledAt!.toISOString(), t.testedAt!.toISOString()))) }
  }
}
export type VerifyOffice = Awaited<ReturnType<typeof verifyOffice>>

/** Everyone who brought this partner: whose prospect it is now, whoever sent a pack of it, and the same for another scout's prospect that is the same experience */
export async function broughtBy(tx: Pick<FieldTx, 'select'>, orgId: string, prospectId: string) {
  const ids = await sameBusiness(tx, orgId, prospectId)
  const sent = await tx.select({ id: fieldVerify.scoutId }).from(fieldVerify).where(inArray(fieldVerify.prospectId, ids))
  const now = await tx.select({ id: fieldProspect.scoutId }).from(fieldProspect).where(inArray(fieldProspect.id, ids))
  return new Set([...now, ...sent].map(s => s.id).filter(Boolean))
}
const team = (orgId: string, db: Pick<FieldTx, 'select'>) => db.select({ id: user.id, name: user.name }).from(member).innerJoin(user, eq(user.id, member.userId)).where(and(eq(member.organizationId, orgId), onTheTeam)).orderBy(asc(user.name))

/** One pack's page: the script, the checklist, the pack itself, and, once it passed, what it can be listed under */
export async function verifyPage(id: string, me: string) {
  const org = await platformOrg()
  const db = getAdminDB()
  const [rules, { checkWarnDays }] = [await rulesNow(VERIFY_RULES), await rulesNow(REMINDER_RULES)]
  const [line] = await lines(org.id, rules, eq(fieldVerify.id, id))
  if (!line) throw refuse(404, 'No such pack')
  const [r] = await db.select().from(fieldVerify).where(eq(fieldVerify.id, id)).limit(1)
  const { pack, photos, visits } = (await prospectRest([line.prospectId], db))(line.prospectId)
  if (!r || !pack) throw refuse(404, 'No such pack')
  const brought = await broughtBy(db, org.id, line.prospectId)
  const [here] = r.scoutId ? await db.select({ role: member.role }).from(member).where(and(eq(member.organizationId, org.id), eq(member.userId, r.scoutId))).limit(1) : []
  const past = await db.select({ id: fieldVerify.id, sentAt: fieldVerify.sentAt, stage: fieldVerify.stage, failed: fieldVerify.failed, note: fieldVerify.failedNote }).from(fieldVerify).where(eq(fieldVerify.prospectId, line.prospectId)).orderBy(desc(fieldVerify.sentAt))
  const [p] = await db.select({ lat: fieldProspect.lat, lng: fieldProspect.lng, hasPhone: fieldProspect.contactPhone, hasName: fieldProspect.contactName }).from(fieldProspect).where(eq(fieldProspect.id, line.prospectId)).limit(1)
  const listing = line.stage === 'passed' && !line.listed ? await canBeListed(db) : null
  const desk = listing && pack.words ? await deskState('supply') : null
  const draft = r.draft as ListingDraft | null
  const [made] = r.productId ? await db.select({ id: product.id, name: product.name, status: product.status, photos: product.photos, host: organization.slug, here: sql<boolean>`exists (select 1 from ${partnerListing} l where l.product_id = ${product.id} and l.kind = 'new')` }).from(product).innerJoin(organization, eq(organization.id, product.organizationId)).where(eq(product.id, r.productId)).limit(1) : []
  const place = rules.papersKept === 'on' && line.stage === 'passed' ? await checksHome(db, r.productId) : null
  const papers = rules.papersKept === 'on' ? await papersOf(line.prospectId, checkWarnDays, today(), db, place && checkFacts(r, place.onFile, today())) : []
  const sees = papers.length ? await deskSees('supply') : null
  // Offered while there is a draft to make, and after, while the draft made here has none
  const offered = rules.photos === 'on' && line.stage === 'passed' && (!line.listed || (made?.here && made.status === 'draft' && !made.photos?.length))
  return {
    ...line, sentAt: r.sentAt.toISOString(), calledAt: r.calledAt?.toISOString() ?? null, lastTryAt: r.lastTryAt?.toISOString() ?? null, testedOn: r.testedOn, testerId: r.testerId, testNote: r.testNote, answers: r.answers as Partial<Record<TestKey, TestAnswer>>, failedAt: r.failedAt as FailedAt | null, why: backWords(r.failed), failedNote: r.failedNote,
    pin: { lat: p!.lat, lng: p!.lng }, hasContact: !!(p!.hasPhone || p!.hasName), pack, photos, note: visits[0]?.note ?? null,
    /** They brought this partner, so they can read it and do none of it */
    mine: brought.has(me),
    /** Whoever would put it right can still open it on their phone */
    scoutHere: isScoutRole(here?.role),
    script: callScript({ site: siteBrand().name, business: line.name, scout: line.scout, heard: line.stage === 'call' ? (await heardBy(line.prospectId))?.say : null, pack }), asked: r.testedAt ? r.asked as AskedItem[] : askedOf(pack.outing, rules), team: (await team(org.id, db)).filter(t => !brought.has(t.id)),
    past: past.filter(x => x.id !== id).map(x => ({ id: x.id, sentAt: x.sentAt.toISOString(), stage: x.stage as VerifyStage, why: backWords(x.failed), note: x.note })),
    listing: listing && { ...listing, no: whyNotListed(pack), gaps: packGaps(pack), atlas: await notToSell(db, org.id, line.prospectId),
      /** The Supply desk's draft from the partner's words (#1104): a suggestion, with what to look at in it, and why it can't draft now */
      draft: draft && { ...draft, look: toLookAt(draft, [pack.words, ...pack.included].join('\n')) }, deskOff: desk?.why ? AI_REFUSALS[desk.why] : null },
    product: made ? { id: made.id, name: made.name, status: made.status, host: made.host } : null,
    /** The papers' photos, what the Supply desk read off each and what was confirmed (#1104), and why it can't read now */
    papers, papersOff: sees && AI_REFUSALS[sees],
    /** Whose checks a confirmed paper can join (#1346): the partner's page at the host its product is sold by */
    checksAt: place && { partner: place.deal.partner, host: place.deal.host, partnershipId: place.deal.id },
    /** The pack's own photos for its draft product (#1266); null when they aren't offered */
    offer: offered ? { most: rules.mostPhotos, ...await photosFor(db, org.id, line.prospectId) } : null
  }
}
export type VerifyPage = Awaited<ReturnType<typeof verifyPage>>

/** A pack's own photos for its draft product, and whether each may be used, by what the atlas says today (#1266) */
export async function photosFor(db: Pick<FieldTx, 'select'>, orgId: string, prospectId: string) {
  const { photos } = (await prospectRest([prospectId], db))(prospectId)
  const said = await photoRights(db, orgId, prospectId)
  return { photos: photosOffered(photos, said.photoRights), notPhotographed: said.notPhotographed }
}

/** The agreements a tested product can go under, and what each partner has in Catalogue already */
async function canBeListed(db: Pick<FieldTx, 'select'>) {
  const [host, partner] = [alias(organization, 'verify_host'), alias(organization, 'verify_partner')]
  const agreements = await db.select({ id: partnership.id, host: host.name, partner: partner.name, commission: partnership.rateBasis }).from(partnership).innerJoin(host, eq(host.id, partnership.hostOrganizationId)).innerJoin(partner, eq(partner.id, partnership.partnerOrganizationId))
    .where(and(eq(partnership.status, 'active'), eq(host.isHost, true))).orderBy(asc(partner.name), asc(host.name))
  const products = agreements.length ? await db.select({ id: product.id, name: product.name, status: product.status, partnershipId: product.partnershipId }).from(product).where(inArray(product.partnershipId, agreements.map(a => a.id))).orderBy(asc(product.name)) : []
  return { agreements: agreements.map(a => ({ ...a, commission: a.commission === 'commission' })), products }
}

interface At { r: Row, orgId: string, pack: ReturnType<typeof packView>, brought: Set<string | null | undefined>, /** The scout logged a no since it was sent */ saidNo: boolean }
/** One thing done to a pack: its prospect locked, the pack where the page saw it, and never by whoever brought the partner */
export async function act<T>(by: string, id: string, stages: VerifyStage[], work: (tx: FieldTx, x: At) => Promise<T>): Promise<T> {
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    const [at] = await tx.select({ prospectId: fieldVerify.prospectId }).from(fieldVerify).where(and(eq(fieldVerify.id, id), eq(fieldVerify.organizationId, org.id))).limit(1)
    if (!at) throw refuse(404, 'No such pack')
    const [p] = await tx.select({ status: fieldProspect.status }).from(fieldProspect).where(eq(fieldProspect.id, at.prospectId)).for('update').limit(1)
    // Read after the wait for it: what was done meanwhile counts
    const [r] = await tx.select().from(fieldVerify).where(eq(fieldVerify.id, id)).limit(1)
    const [k] = await tx.select().from(fieldPack).where(eq(fieldPack.prospectId, at.prospectId)).limit(1)
    if (!p || !r || !k) throw refuse(404, 'No such pack')
    if (r.stage === 'taken_back') throw refuse(409, 'The scout took it back to change something. It comes again when they send it.', { reason: 'moved' })
    if (!stages.includes(r.stage as VerifyStage)) throw refuse(409, 'Somebody did this already. Reload the page.', { reason: 'moved' })
    const brought = await broughtBy(tx, org.id, at.prospectId)
    if (brought.has(by)) throw refuse(403, 'You brought this partner, so somebody else checks it.', { reason: 'own' })
    return await work(tx, { r, orgId: org.id, pack: packView(k), brought, saidNo: p.status === 'declined' })
  })
}
const about = (r: Row, by: string) => ({ subject: { type: 'field_prospect', id: r.prospectId }, userId: by })
const willing = (x: At) => {
  if (x.saidNo) throw refuse(409, 'They told the scout no since this was sent. Send it back.', { reason: 'declined' })
}

/** Back to the scout with why: the pack opens again on their phone, and sent again it starts from the call */
async function back(tx: FieldTx, r: Row, by: string, from: FailedAt, failed: string[], words: string | null) {
  await tx.update(fieldVerify).set({ stage: 'returned', failedAt: from, failed, failedNote: words, endedAt: new Date() }).where(eq(fieldVerify.id, r.id))
  await tx.update(fieldPack).set({ status: 'draft', submittedAt: null }).where(eq(fieldPack.prospectId, r.prospectId))
  await trace({ action: 'prospect.sent_back', ...about(r, by), facts: { from, items: failed.length } }, tx)
}

/** The scout's fee for this partner, once whatever happens to the pack later (#1107 pays it), and once when two scouts found the same one: whoever's passed first. One taken back (D504) isn't in the way of another scout who brings the business properly, but never earns its own pack a second fee */
async function earnFee(tx: FieldTx, orgId: string, r: Row, by: string) {
  if (!r.scoutId) return
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field_fee:${orgId}`}))`)
  if ((await tx.select({ id: fieldVerify.id }).from(fieldVerify).where(and(inArray(fieldVerify.prospectId, await sameBusiness(tx, orgId, r.prospectId)), isNotNull(fieldVerify.feeEarnedAt),
    or(eq(fieldVerify.prospectId, r.prospectId), sql`not exists (select 1 from scout_pay_line f join scout_pay_line b on b.takes_back_id = f.id where f.verify_id = ${fieldVerify.id})`))).limit(1)).length) return
  await tx.update(fieldVerify).set({ feeEarnedAt: new Date() }).where(eq(fieldVerify.id, r.id))
  await trace({ action: 'prospect.fee_earned', ...about(r, by), facts: { person: r.scoutId } }, tx)
}

/** What came of a call: nobody answered, or each point confirmed or not. One that isn't sends the pack back */
export async function recordCall(by: string, id: string, call: { answered: false } | { answered: true, points: Record<CallPoint, boolean>, note?: string | null }) {
  const rules = await rulesNow(VERIFY_RULES)
  const [at] = await getAdminDB().select({ prospectId: fieldVerify.prospectId }).from(fieldVerify).where(eq(fieldVerify.id, id)).limit(1)
  const heard = at && call.answered ? await heardBy(at.prospectId) : null
  const done = await act(by, id, ['call'], async (tx, x) => {
    const { r } = x
    if (!call.answered) {
      await tx.update(fieldVerify).set({ tries: r.tries + 1, lastTryAt: new Date() }).where(eq(fieldVerify.id, id))
      await trace({ action: 'prospect.call_tried', ...about(r, by), facts: { items: r.tries + 1 } }, tx)
      return { stage: 'call' as VerifyStage }
    }
    const failed = CALL_KEYS.filter(k => !call.points[k])
    if (failed.length) {
      const words = note(call.note)
      if (!words) throw refuse(422, 'Tell the scout what to put right.')
      await back(tx, r, by, 'call', failed, words)
      return { stage: 'returned' as VerifyStage }
    }
    willing(x)
    await tx.update(fieldVerify).set({ stage: 'test', calledAt: new Date(), calledBy: by, calledPhone: sql`(select p.contact_phone from field_prospect p where p.id = ${r.prospectId}::uuid)` }).where(eq(fieldVerify.id, id))
    await trace({ action: 'prospect.call_passed', ...about(r, by) }, tx)
    if (rules.feeAt === 'call') await earnFee(tx, x.orgId, r, by)
    return { stage: 'test' as VerifyStage }
  })
  // The script opened with how we heard of them, when a tip led us there (#1110)
  if (heard) await toldThem(by, heard.tipId)
  return done
}

const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d)
/** Somebody on 82Brands' team who didn't bring the partner */
async function mayTest(tx: FieldTx, x: At, testerId: string) {
  if (x.brought.has(testerId)) throw refuse(422, 'They brought this partner, so somebody else tries it.', { reason: 'own' })
  if (!(await team(x.orgId, tx)).some(t => t.id === testerId)) throw refuse(422, 'Choose someone on the team.')
}

/** The day somebody goes to try it, and who. Changed as often as it moves */
export async function bookTest(by: string, id: string, plan: { day: string, tester: string }) {
  return await act(by, id, ['test'], async (tx, x) => {
    willing(x)
    if (!isDay(plan.day) || plan.day < today()) throw refuse(422, 'Choose a day from today on.')
    await mayTest(tx, x, plan.tester)
    await tx.update(fieldVerify).set({ testDay: plan.day, testerId: plan.tester }).where(eq(fieldVerify.id, id))
    await trace({ action: 'prospect.test_booked', ...about(x.r, by), facts: { onDate: plan.day, person: plan.tester } }, tx)
    return { stage: 'test' as VerifyStage }
  })
}

/** How the test went, written down from the checklist. What must pass and didn't sends the pack back, with why */
export async function recordTest(by: string, id: string, test: { on: string, tester: string, answers: Partial<Record<TestKey, TestAnswer>>, note?: string | null, back?: string | null }) {
  const rules = await rulesNow(VERIFY_RULES)
  return await act(by, id, ['test'], async (tx, x) => {
    const { r, pack } = x
    const called = r.calledAt!.toISOString().slice(0, 10)
    if (!isDay(test.on) || test.on > today() || test.on < called) throw refuse(422, 'The day it was tried is from the day of the call to today.')
    await mayTest(tx, x, test.tester)
    const { missing, failed } = judgeTest(pack.outing, rules, test.answers)
    if (missing.length) throw refuse(422, `Answer every line. ${missing.length} left.`, { missing })
    // Only the lines that were asked, so nothing else a request holds is kept
    const asked = askedOf(pack.outing, rules)
    const answers = Object.fromEntries(asked.map(i => [i.key, test.answers[i.key]!]))
    const done = { testedOn: test.on, testedAt: new Date(), testerId: test.tester, recordedBy: by, asked, answers, testNote: note(test.note) }
    if (failed.length) {
      const words = note(test.back)
      if (!words) throw refuse(422, 'Tell the scout what to put right.')
      await tx.update(fieldVerify).set(done).where(eq(fieldVerify.id, id))
      await back(tx, r, by, 'test', failed, words)
      return { stage: 'returned' as VerifyStage }
    }
    willing(x)
    await tx.update(fieldVerify).set({ ...done, stage: 'passed', endedAt: new Date() }).where(eq(fieldVerify.id, id))
    await trace({ action: 'prospect.test_passed', ...about(r, by), facts: { onDate: test.on, person: test.tester } }, tx)
    // Whichever check earns it, both have passed now
    await earnFee(tx, x.orgId, r, by)
    return { stage: 'passed' as VerifyStage }
  })
}

/** Sent back outside a check: they said no since, or a price moved after it passed. Never once it is a product */
export async function sendBack(by: string, id: string, words: string) {
  return await act(by, id, ['call', 'test', 'passed'], async (tx, { r }) => {
    if (r.listedAt) throw refuse(409, 'It is in Catalogue already. Change it there.')
    const said = note(words)
    if (!said) throw refuse(422, 'Tell the scout what to put right.')
    await back(tx, r, by, r.stage as FailedAt, [], said)
    return { stage: 'returned' as VerifyStage }
  })
}

/** Marks a passed pack as the product it became, and its atlas entry with it */
async function listed(tx: FieldTx, x: At, by: string, productId: string) {
  await tx.update(fieldVerify).set({ productId, listedAt: new Date(), listedBy: by }).where(eq(fieldVerify.id, x.r.id))
  const tied = await tieProduct(tx, x.orgId, x.r.prospectId, productId, by)
  await trace({ action: 'prospect.listed', ...about(x.r, by), facts: { item: productId } }, tx)
  return tied
}

/** A draft product out of a pack that passed, by the partner's listing path (D292): the pack's own prices, days and words, and what only the test could say */
export async function makeProduct(by: string, id: string, given: ListingGiven & { partnershipId: string }, /** Its photos, put on once it is made (verifyPhotos.ts) */ chosen: PhotoChoice[] = []) {
  const money = await listingMoney()
  const { photos: offers, mostPhotos } = await rulesNow(VERIFY_RULES)
  const { partnershipId, ...words } = given
  const productId = await act(by, id, ['passed'], async (tx, x) => {
    if (x.r.listedAt) throw refuse(409, 'It is in Catalogue already.', { reason: 'moved' })
    willing(x)
    const no = whyNotListed(x.pack) ?? packGaps(x.pack) ?? (await notToSell(tx, x.orgId, x.r.prospectId))?.why
    if (no) throw refuse(422, no)
    const details = listingFromPack(x.pack, words)
    if (!details) throw refuse(422, 'Choose one of the pack\'s prices.')
    // What to bring ends the description, so alone it could pass for one
    if (words.description.trim().length < LISTING_DESCRIPTION_MIN) throw refuse(422, `Say what guests do, in at least ${LISTING_DESCRIPTION_MIN} characters.`)
    if (details.included.length > LISTING_LIMITS.lines) throw refuse(422, `Keep what is included to ${LISTING_LIMITS.lines} lines, the pack's own with it.`)
    if (details.description.length > LISTING_LIMITS.description) throw refuse(422, `Keep what guests do, with what to bring, under ${LISTING_LIMITS.description} characters.`)
    // Refused before anything is made, not after
    const photo = !chosen.length ? null : offers !== 'on' ? 'A pack\'s photos aren\'t offered now. Take them off.' : photoChoiceProblem(chosen, (await photosFor(tx, x.orgId, x.r.prospectId)).photos, mostPhotos)
    if (photo) throw refuse(422, photo)
    // What a person confirmed, kept beside what the desk had drafted
    await tx.update(fieldVerify).set({ wording: { title: words.name, what: words.description, included: words.alsoIncluded, bring: words.bring, check: '' }, wordingAt: new Date(), wordingBy: by }).where(eq(fieldVerify.id, id))
    const made = await takeOnTested(tx, { partnershipId, details, needsLicence: x.pack.outing !== 'neither', testedOn: x.r.testedOn!, testedBy: x.r.testerId, pin: x.pack.meeting, by, money })
    await listed(tx, x, by, made.productId)
    return made.productId
  })
  await gateFromPack(by, id, productId)
  await afterTakenOn(productId)
  return { productId }
}

/**
 * The gate the scout pinned becomes the partner's own, for a product made
 * or one the pack is linked to, with its photo and the
 * day they stood there (#1307, D484). One the partner has already is left
 * alone; and where they sell other things already, it is this product's
 * alone, so nothing else they do is said to meet there. Its link opens for guests only once the product is on sale. After the
 * product, never in its transaction: the photo is drawn again, and a store
 * that is down leaves a product with no gate, which the host can ask for.
 */
async function gateFromPack(by: string, verifyId: string, productId: string) {
  try {
    const db = getAdminDB()
    const [r] = await db.select({ pack: fieldPack, supplier: product.supplierOrganizationId, host: product.organizationId, kind: product.kind }).from(fieldVerify).innerJoin(fieldPack, eq(fieldPack.prospectId, fieldVerify.prospectId)).innerJoin(product, eq(product.id, productId)).where(eq(fieldVerify.id, verifyId)).limit(1)
    const g = r?.pack.gate
    if (!r || !g?.landmark || !g.place || r.pack.meetingLat == null || r.pack.meetingLng == null || r.supplier === r.host || !isMeetKind(r.kind)) return
    if (await gateRow({ kind: 'business', organizationId: r.supplier }) || await gateRow({ kind: 'product', organizationId: r.host, productId })) return
    const others = await db.$count(product, and(eq(product.supplierOrganizationId, r.supplier), ne(product.id, productId), inArray(product.kind, [...MEET_KINDS])))
    const of = others ? { kind: 'product', organizationId: r.host, productId } as const : { kind: 'business', organizationId: r.supplier } as const
    const [shot] = await db.select().from(fieldPhoto).where(and(eq(fieldPhoto.prospectId, r.pack.prospectId), eq(fieldPhoto.isGate, true))).limit(1)
    const photo = shot ? await readFieldPhoto(shot) : null
    // A longer note, or one with a number in it, was for us: the gate goes without it
    const look = 'words' in checkGateWords({ look: r.pack.meetingNote }, { road: false }) ? r.pack.meetingNote : null
    await saveGate(of, { words: { ...g, look }, pin: { lat: r.pack.meetingLat, lng: r.pack.meetingLng, within: g.within }, there: g.on != null, on: g.on ?? undefined, landmarkPin: g.landmarkPin ? { ...g.landmarkPin, within: g.landmarkWithin } : null, photo: photo ?? undefined, spot: photo ? g.spot : null }, { as: 'scout', userId: by })
  }
  catch (e) {
    console.warn(`[gates] a pack's gate wasn't pinned for product ${productId}: ${String((e as Error)?.message ?? e).slice(0, 160)}`)
  }
}

/** A pack whose product is in Catalogue already: a stay, a car, or one the partner wrote itself. The product gets the day it was tried when it has none, and nothing else. `tied`: whether its atlas entry is that product too */
export async function linkProduct(by: string, id: string, productId: string) {
  const out = await act(by, id, ['passed'], async (tx, x) => {
    if (x.r.listedAt) throw refuse(409, 'It is in Catalogue already.', { reason: 'moved' })
    const [p] = await tx.select({ id: product.id }).from(product).innerJoin(partnership, eq(partnership.id, product.partnershipId)).where(and(eq(product.id, productId), eq(partnership.status, 'active'))).limit(1)
    if (!p) throw refuse(422, 'Choose a product of a partner with an agreement.')
    const no = await notToSell(tx, x.orgId, x.r.prospectId)
    if (no && no.productId !== productId) throw refuse(422, no.why)
    await tx.update(product).set({ testedOn: x.r.testedOn, testedBy: x.r.testerId }).where(and(eq(product.id, productId), isNull(product.testedOn)))
    const tied = await listed(tx, x, by, productId)
    return { productId, tied: tied || no?.productId === productId }
  })
  await gateFromPack(by, id, productId)
  return out
}
