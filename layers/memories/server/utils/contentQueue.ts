import { and, desc, eq, inArray, lt, ne, or, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { approval, contentItem, memoryItem, organization, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { askDesk, deskState } from '../../../concierge/server/utils/aiGateway'
import type { ModelMessage } from '../../../concierge/server/utils/conciergeModels'
import { staffReadingTools } from '../../../concierge/server/lib/deskToolDefs'
import { staffDeskExec } from '../../../concierge/server/utils/deskTools'
import { leaveTask } from '../../../concierge/server/utils/deskTasks'
import { AI_REFUSALS } from '../../../concierge/shared/utils/aiDesks'
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { askApproval, decline, edit as editApproval, nudge } from '../../../rules/server/approvals/approvals'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { contentFileName, contentProblem, contentCopies, pictureMadeAllowed, CONTENT_PARTS, readContent, showsProblem, type ContentWords, type PictureMade } from '../../shared/utils/contentQueue'
import { CONTENT_QUEUE_RULES, type ContentQueueRules } from '../../shared/utils/contentQueueRules'
import { sniffMemoryType } from '../../shared/utils/memories'
import { againWords, type ContentAsk } from '../lib/contentQueueWork'
import { contentPeopleWords, siteAddress, sourceOf, wordsOf, wordsPrint, type Item, type Source } from './contentQueueApproval'
import { kitBytes, kitNow, partnersWithoutKit } from './contentQueueKits'
import { GONE, namesOnTrip, photoBytes, photoNow, photosToWrite, placeOfPhoto } from './contentQueuePhotos'

/**
 * The content queue (#1101, D512, D513): a person picks a photo a guest
 * allowed, or a new partner, says what is in the picture, who can be
 * recognised and whether AI was used; the Growth desk drafts the words; a
 * person says yes in the approvals inbox; then a person downloads and copies.
 * **The app posts and sends nothing**, and has nothing to do it with. Every
 * model call is `askDesk()`'s. Never logs a word of a draft or what is in a
 * photo. docs/code/94-content-queue.md
 */
export class ContentError extends Error {
  constructor(public statusCode: number, message: string) { super(message) }
}
export function contentFail(err: unknown): never {
  if (err instanceof ContentError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
  throw err
}
/** Longer than two answers with their tools take at their longest: one still writing then was cut off by a stop */
const CUT_OFF_MS = 15 * 60_000
const today = () => new Date().toISOString().slice(0, 10)
const LEFT = 'It waits for a person in System → AI desks.'
const about = (d: Pick<Item, 'id'>) => ({ type: 'content_item', id: d.id })

async function rulesOn(): Promise<ContentQueueRules> {
  const rules = await rulesNow(CONTENT_QUEUE_RULES)
  if (rules.switch !== 'on') throw new ContentError(409, 'The content queue is switched off.')
  return rules
}
async function platformId(): Promise<string> {
  const [o] = await getAdminDB().select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
  if (!o) throw new ContentError(503, 'The platform organisation isn\'t set up yet.')
  return o.id
}
async function itemOf(id: string): Promise<Item> {
  const [d] = await getAdminDB().select().from(contentItem).where(and(eq(contentItem.id, id), eq(contentItem.organizationId, await platformId()))).limit(1)
  if (!d || d.status === 'off') throw new ContentError(404, 'It isn\'t in the queue any more.')
  return d
}

/* ---------- Writing ---------- */

/** One question to the desk. What it was refused for, or that the provider failed, is a ContentError in words; the gateway has left the task */
async function ask(d: Item, a: ContentAsk, history: ModelMessage[]): Promise<string> {
  const day = today()
  let r
  try {
    r = await askDesk({ desk: 'growth', prompt: a.prompt, context: { siteName: siteBrand().name, today: day }, history, outside: a.outside, tools: staffReadingTools('growth'), exec: staffDeskExec('growth', { origin: siteAddress(), today: day }), about: about(d) })
  }
  catch (e) {
    // Only what the gateway counted and left as a task is the provider's; anything else is ours, and is thrown as it is
    if (!('task' in (e as object))) throw e
    throw new ContentError(502, `The AI didn't answer. ${LEFT}`)
  }
  if (r.refused) throw new ContentError(409, `The Growth desk can't do it now: ${AI_REFUSALS[r.refused].charAt(0).toLowerCase()}${AI_REFUSALS[r.refused].slice(1)} ${r.task ? LEFT : ''}`.trim())
  if (!r.reply) throw new ContentError(502, `The AI didn't answer. ${LEFT}`)
  return r.reply
}

/** Asks, holds the answer to the rules, and asks once more when it breaks one */
async function words(d: Item, s: Source, rules: ContentQueueRules): Promise<{ words: ContentWords, note: string | null } | { problem: string }> {
  const history: ModelMessage[] = [{ role: 'user', text: s.ask.question }]
  let problem = ''
  for (let go = 0; go < 2; go++) {
    const reply = await ask(d, s.ask, history)
    const got = readContent(d.kind, reply)
    problem = got ? contentProblem(d.kind, got.words, { rules, known: s.ask.known, names: s.names }) ?? '' : 'A part is missing or there twice.'
    if (got && !problem) return got
    history.push({ role: 'assistant', text: reply, toolCalls: [] }, { role: 'user', text: againWords(problem) })
  }
  return { problem }
}

/** Writes for a row this call has claimed (`writing`), and puts it in the approvals inbox */
async function write(d: Item, by: string, rules: ContentQueueRules): Promise<{ id: string }> {
  const db = getAdminDB()
  const mine = and(eq(contentItem.id, d.id), eq(contentItem.status, 'writing'))
  try {
    const s = await sourceOf(d, rules)
    if ('why' in s) {
      // Stopped as it was picked, or since: nothing a person said about the photo is kept either
      if (d.kind === 'post') await db.update(contentItem).set(GONE).where(mine)
      throw new ContentError(409, s.why)
    }
    const w = await words(d, s, rules)
    if ('problem' in w) {
      await leaveTask({ desk: 'growth', why: 'drafted', title: d.kind === 'kit' ? 'Write a launch kit by hand' : 'Write a photo\'s words by hand', // Never the words it broke: a task is kept, and a guest's no can't reach it
        note: 'What the desk wrote broke a rule twice. It is in System → Content queue.', about: about(d) })
      throw new ContentError(422, `What it wrote broke a rule twice, so it was thrown away. ${w.problem} ${d.version ? 'The words you had are still here.' : LEFT}`)
    }
    const [done] = await db.update(contentItem).set({ status: 'written', words: w.words, edited: null, note: w.note, version: sql`${contentItem.version} + 1`, approvalId: null }).where(mine).returning()
    // Taken back while it was being written: its words are thrown away
    if (!done) throw new ContentError(409, 'It was taken out of the queue while it was being written.')
    await trace({ action: 'content.written', level: 'platform', userId: by, subject: about(d), facts: { kind: d.kind, photo: d.memoryItemId ?? d.photoId, partner: d.partnerOrganizationId, version: done.version } })
    await putInInbox(done)
    return { id: done.id }
  }
  catch (e) {
    // Written before: what there was is still there. Ours and not the desk's: its place is given back, so it can be asked for again
    await db.update(contentItem).set({ status: d.version ? 'written' : e instanceof ContentError ? 'failed' : 'off' }).where(mine)
    throw e
  }
}

async function putInInbox(d: Item) {
  const db = getAdminDB()
  // Never what is in the picture, nor the words: this is kept, and emailed
  const why = [d.kind === 'kit' ? 'A new partner has something on sale and no launch kit.' : 'Whoever added this photo said it may be used publicly.']
  let id: string | undefined
  try { id = (await askApproval({ kind: 'content', input: { item: d.id, version: d.version, words: wordsPrint(d, d.words) }, why, source: 'desk', desk: 'growth' }))?.id }
  catch (e) {
    const x = e as { statusCode?: number, statusMessage?: string }
    if (x.statusCode !== 409) throw e
    throw new ContentError(409, x.statusMessage ?? 'It can\'t be asked for now.')
  }
  if (id) await db.update(contentItem).set({ approvalId: id }).where(eq(contentItem.id, d.id))
  await nudge()
}

/* ---------- What a person asks for ---------- */

/** Holds a trip's place in the queue while it is counted, so two people at once can't pass the most a trip may have */
export async function draftPhoto(photoId: string, given: { shows: string, people: 'none' | 'agreed', peopleWhere?: string, made: PictureMade }, by: string) {
  const rules = await rulesOn()
  const p = await photoNow(photoId, rules.afterDays)
  if ('why' in p) throw new ContentError(409, p.why)
  const [names, place] = await Promise.all([namesOnTrip(p.photo), placeOfPhoto(p.photo.stop)])
  const bad = showsProblem(given.shows, names, place?.name)
  if (bad) throw new ContentError(422, bad)
  if (!pictureMadeAllowed(given.made, p.photo.publicOkAi)) throw new ContentError(422, 'Whoever added it says AI was used to make or change it, so it can\'t be "A photo, no AI".')
  const where = given.people === 'agreed' ? given.peopleWhere?.trim() ?? '' : null
  if (where != null && (where.length < 5 || where.length > 200 || scrubContact(where).removed.length)) throw new ContentError(422, 'Say where the written agreements are kept, in 5 to 200 characters, without a phone number or an email.')
  const org = await platformId()
  const d = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`content-queue:${p.photo.groupId}`}))`)
    const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(contentItem).innerJoin(memoryItem, eq(memoryItem.id, contentItem.memoryItemId)).where(and(eq(memoryItem.groupId, p.photo.groupId), ne(contentItem.status, 'off')))
    if ((n?.n ?? 0) >= rules.tripPhotos) throw new ContentError(409, `This trip has ${rules.tripPhotos} photos in the queue already, the most one may have.`)
    const [row] = await tx.insert(contentItem).values({ organizationId: org, kind: 'post', memoryItemId: photoId, made: given.made, people: given.people, peopleWhere: where, shows: given.shows.trim(), askedBy: by }).onConflictDoNothing().returning()
    return row
  })
  if (!d) throw new ContentError(409, 'It is in the queue already. Reload the page.')
  return write(d, by, rules)
}

export async function draftKit(given: { partner: string, product: string, photo: string, made: PictureMade }, by: string) {
  const rules = await rulesOn()
  const k = await kitNow({ partnerId: given.partner, productId: given.product, photoId: given.photo })
  if ('why' in k) throw new ContentError(409, k.why!)
  const [d] = await getAdminDB().insert(contentItem).values({ organizationId: await platformId(), kind: 'kit', partnerOrganizationId: given.partner, productId: given.product, photoId: given.photo, made: given.made, askedBy: by }).onConflictDoNothing().returning()
  if (!d) throw new ContentError(409, 'They have a kit already. Reload the page.')
  return write(d, by, rules)
}

/** The words again, over ones nobody has said yes to, one that failed, or one a stop cut off */
export async function writeContentAgain(id: string, by: string) {
  const rules = await rulesOn()
  const was = await itemOf(id)
  const [d] = await getAdminDB().update(contentItem).set({ status: 'writing', askedBy: by, ...await asChanged(was) })
    .where(and(eq(contentItem.id, id), or(inArray(contentItem.status, ['written', 'failed']), and(eq(contentItem.status, 'writing'), lt(contentItem.updatedAt, new Date(Date.now() - CUT_OFF_MS)))))).returning()
  if (!d) throw new ContentError(409, was.status === 'ready' ? 'It is approved already. Take it out of the queue to start again.' : 'It is being written. Reload the page in a minute.')
  // The yes the old words waited for goes with them. Answered a moment ago: nothing is left to close
  if (was.approvalId) await decline(was.approvalId, 'Written again', by).catch(() => {})
  return write(d, by, rules)
}

/** One person at a time with one item's words and its approval, which are two rows. The lock goes with its transaction, whatever happens */
const alone = <T>(id: string, work: () => Promise<T>): Promise<T> => getAdminDB().transaction(async (tx) => {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`content-item:${id}`}))`)
  return work()
})

/** Asks for the yes again on one that was declined, ran out or was closed. A new version: an approval a stop left without its item finds nothing to do */
export async function askContentAgain(id: string) {
  await rulesOn()
  return alone(id, () => askNow(id))
}
async function askNow(id: string) {
  const d = await itemOf(id)
  const [a] = d.approvalId ? await getAdminDB().select({ status: approval.status }).from(approval).where(eq(approval.id, d.approvalId)).limit(1) : []
  if (d.status !== 'written' || (a && ['waiting', 'doing'].includes(a.status))) throw new ContentError(409, 'It doesn\'t need asking for again. Reload the page.')
  const [now] = await getAdminDB().update(contentItem).set({ ...await asChanged(d), version: sql`${contentItem.version} + 1` }).where(and(eq(contentItem.id, d.id), eq(contentItem.status, 'written'))).returning()
  if (now) await putInInbox(now)
  return { asked: true }
}

/** A person's change is kept as the words from here on: asked for or written again, it isn't lost */
async function asChanged(d: Item): Promise<Pick<Item, 'words' | 'edited'>> {
  const [a] = d.approvalId ? await getAdminDB().select({ input: approval.input }).from(approval).where(eq(approval.id, d.approvalId)).limit(1) : []
  return { words: (a && wordsOf(d, a.input.words)) || d.words, edited: null } as Pick<Item, 'words' | 'edited'>
}

/**
 * A person's change, held to the same rules (`look()`). The words are kept here
 * and the approval is given their fingerprint, by its own `edit()`: a stop
 * between the two leaves it about the words it was about
 */
export async function changeContentWords(id: string, seal: string, given: Record<string, string>, by: string) {
  await rulesOn()
  return alone(id, () => changeNow(id, seal, given, by))
}
async function changeNow(id: string, seal: string, given: Record<string, string>, by: string) {
  const d = await itemOf(id)
  const words = Object.fromEntries((CONTENT_PARTS[d.kind] as readonly string[]).map(k => [k, given[k]?.trim() ?? '']))
  if (Object.values(words).some(w => !w)) throw new ContentError(400, 'Send every part, none of them empty.')
  if (d.status !== 'written' || !d.approvalId) throw new ContentError(409, 'It isn\'t waiting for a yes. Reload the page.')
  // Changed to something else since they opened it: theirs isn't written over the other's
  const [a] = await getAdminDB().select({ seal: approval.seal }).from(approval).where(eq(approval.id, d.approvalId)).limit(1)
  if (a?.seal !== seal) throw new ContentError(409, 'Somebody changed it since you opened it. Copy what you wrote, then reload the page.')
  const [kept] = await getAdminDB().update(contentItem).set({ ...await asChanged(d), edited: words }).where(and(eq(contentItem.id, id), eq(contentItem.status, 'written'), eq(contentItem.updatedAt, d.updatedAt))).returning({ id: contentItem.id })
  if (!kept) throw new ContentError(409, 'Somebody changed it since you opened it. Reload the page.')
  return editApproval(d.approvalId, seal, { words: wordsPrint(d, words) }, by)
}

/** Out of the queue, words and all. The photo stays in its album, allowed, and can be picked again */
export async function takeContentOut(id: string, by: string) {
  const d = await itemOf(id)
  const [done] = await getAdminDB().update(contentItem).set(GONE).where(and(eq(contentItem.id, id), ne(contentItem.status, 'off'))).returning({ id: contentItem.id })
  if (!done) return { ok: true }
  if (d.approvalId && d.status === 'written') await decline(d.approvalId, 'Taken out of the queue', by).catch(() => {})
  await trace({ action: 'content.taken_out', level: 'platform', userId: by, subject: about(d), facts: { kind: d.kind, was: d.status } })
  return { ok: true }
}

/** A person says they posted it, or gave the kit to the partner. The app did neither */
export async function markContentUsed(id: string, by: string) {
  const [done] = await getAdminDB().update(contentItem).set({ usedAt: new Date() }).where(and(eq(contentItem.id, id), eq(contentItem.status, 'ready'), sql`${contentItem.usedAt} is null`)).returning({ id: contentItem.id, kind: contentItem.kind })
  if (done) await trace({ action: 'content.used', level: 'platform', userId: by, subject: about(done), facts: { kind: done.kind } })
  else if ((await itemOf(id)).status !== 'ready') throw new ContentError(409, 'It isn\'t approved, so it can\'t have been used.')
  return { ok: true }
}

/* ---------- The picture ---------- */

/**
 * An approved picture to download: read from the album's own store, or the
 * product's, there and then; drawn again as a JPEG with nothing hidden in it;
 * and named for what it is of, and for AI where AI was used. Its permission is
 * asked for again first.
 */
export async function pictureToDownload(id: string, by: string): Promise<{ name: string, bytes: Uint8Array }> {
  const rules = await rulesOn()
  const d = await itemOf(id)
  if (d.status !== 'ready') throw new ContentError(409, 'It isn\'t approved yet, so it can\'t be downloaded.')
  const s = await sourceOf(d, rules)
  if ('why' in s) throw new ContentError(409, s.why)
  const stored = s.photo ? await photoBytes(s.photo) : await kitBytes(s.kit!.photo.id)
  if (!stored) throw new ContentError(404, 'The picture isn\'t there any more.')
  const bytes = await sharp(stored).rotate().flatten({ background: '#ffffff' }).toColourspace('srgb').jpeg({ quality: 88 }).toBuffer()
  await trace({ action: 'content.downloaded', level: 'platform', userId: by, subject: about(d), facts: { kind: d.kind, photo: d.memoryItemId ?? d.photoId } })
  return { name: contentFileName({ about: s.about, made: d.made, id: d.id }), bytes }
}

/** An allowed photo, for the person who decides what to do with it. Never one that isn't allowed, whatever its address */
export async function photoToSee(id: string, small: boolean): Promise<{ type: string, name: string, bytes: Uint8Array }> {
  await rulesOn()
  const p = await photoNow(id)
  if ('why' in p) throw new ContentError(404, p.why)
  const bytes = await photoBytes(p.photo, small)
  if (!bytes) throw new ContentError(404, 'The photo isn\'t there any more.')
  // Saved from the page, it says what it is: nobody has approved it, and AI where anyone said so
  const [d] = await getAdminDB().select({ made: contentItem.made }).from(contentItem).where(and(eq(contentItem.memoryItemId, id), ne(contentItem.status, 'off'))).limit(1)
  const made = d?.made ?? (p.photo.publicOkAi ? 'ai_edited' as const : 'camera' as const)
  return { type: sniffMemoryType(bytes) ?? 'application/octet-stream', name: contentFileName({ about: 'not-approved', made, id }), bytes }
}

/* ---------- The page ---------- */

export async function contentQueuePage(by: string) {
  const db = getAdminDB()
  const rules = await rulesNow(CONTENT_QUEUE_RULES)
  const on = rules.switch === 'on'
  const [state, rows, [me], toWrite, partners] = await Promise.all([
    deskState('growth'),
    db.select({ d: contentItem, a: approval, partner: organization.name }).from(contentItem).leftJoin(approval, eq(approval.id, contentItem.approvalId)).leftJoin(organization, eq(organization.id, contentItem.partnerOrganizationId))
      .where(and(eq(contentItem.organizationId, await platformId()), ne(contentItem.status, 'off'))).orderBy(sql`${contentItem.status} = 'ready'`, desc(contentItem.updatedAt)).limit(200),
    db.select({ twoStep: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, by)).limit(1),
    // Off, nobody looks at a guest's photo, not even its first line
    on ? photosToWrite(rules.afterDays) : { photos: [], more: 0, early: 0 },
    on ? partnersWithoutKit(rules.newPartnerDays) : []
  ])
  const items = await Promise.all(rows.map(async ({ d, a, partner }) => {
    const s = await sourceOf(d, rules)
    const stopped = 'why' in s ? s.why : null
    const waits = d.status === 'written' && a?.status === 'waiting' && a.expiresAt > new Date()
    // What waits is the approval's own words, changed or not
    const now = (a && d.status === 'written' ? wordsOf(d, a.input.words) : null) ?? d.words as ContentWords
    return {
      id: d.id, kind: d.kind, at: d.updatedAt.toISOString(), stopped, partner,
      title: d.kind === 'kit' ? `Launch kit: ${partner}` : 'Guest\'s photo',
      place: 'why' in s ? null : s.kit?.name ?? s.ask.outside[0]?.text?.split('\n')[0] ?? null,
      picture: stopped ? null : d.kind === 'kit' ? (s as Source).kit!.photo.src : on ? `/api/admin/content-queue/photos/${d.memoryItemId}?small=1` : null,
      made: d.made, people: contentPeopleWords(d), where: d.peopleWhere, shows: stopped ? null : d.shows, note: stopped ? null : d.note,
      state: d.status === 'writing' && d.updatedAt.getTime() < Date.now() - CUT_OFF_MS ? 'cut_off' as const : d.status !== 'written' ? d.status : waits || a?.status === 'doing' ? 'waiting' as const : a?.status === 'declined' ? 'declined' as const : a?.status === 'withdrawn' ? 'withdrawn' as const : 'ran_out' as const,
      // Stopped, nothing of it is shown again
      parts: stopped ? [] : (CONTENT_PARTS[d.kind] as readonly (keyof ContentWords)[]).flatMap(key => now[key] ? [{ key, text: now[key]! }] : []),
      // Whole, with the line about AI and our link: only once somebody said yes, and only while it may still be used
      copies: d.status === 'ready' && !('why' in s) && on ? contentCopies(d.kind, now, d.made, s.links) : [],
      file: d.status === 'ready' && !('why' in s) ? contentFileName({ about: s.about, made: d.made, id: d.id }) : null,
      reason: a?.status === 'declined' ? a.reason : null, usedAt: d.usedAt?.toISOString() ?? null,
      approval: waits ? { id: a.id, seal: a.seal, cannot: a.now?.cant ? a.will.split('\n')[0]! : null, expiresAt: a.expiresAt.toISOString(), changed: !!a.firstInput } : null
    }
  }))
  const places = new Map(await Promise.all([...new Set(toWrite.photos.map(p => p.stop))].map(async s => [s, (await placeOfPhoto(s))?.name ?? null] as const)))
  return {
    on, twoStep: !!me?.twoStep, tripPhotos: rules.tripPhotos,
    desk: { on: state.on, why: state.why ? AI_REFUSALS[state.why] : null },
    // No name, no trip's name and no link to its album: a photo is known by what it is of
    photos: toWrite.photos.map(p => ({ id: p.id, occasion: p.occasion, month: p.takenAt.toISOString().slice(0, 7), place: places.get(p.stop) ?? null, ai: p.publicOkAi, small: !!p.smallKey })),
    more: toWrite.more, early: toWrite.early, partners, items
  }
}
export type ContentQueuePage = Awaited<ReturnType<typeof contentQueuePage>>
