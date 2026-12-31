import { and, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { contentItem, groupMember, groupTraveller, groupPlan, memoryItem, memoryMember, product, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { albumStateOf, albumToday } from './memoryData'
import { memoryStorage } from './memoryStore'
import { whyNotPhoto, type PhotoFacts } from '../../shared/utils/contentQueue'

/**
 * The one way out of an album for anything but the album itself (#1101, D512;
 * a one-way door, docs/code/35-one-way-doors.md). Only a photo whose own
 * adder allowed it is ever read here, and `whyNotPhoto()` is asked again on
 * every read, so a take-back, a Not in our story mark, a removal or someone
 * leaving the plan counts at once. Nothing is copied or cached: the bytes
 * come from the album's own store each time, and go when the album goes.
 */
const COLUMNS = {
  id: memoryItem.id, groupId: memoryItem.groupId, kind: memoryItem.kind, shelf: memoryItem.shelf, type: memoryItem.type,
  objectKey: memoryItem.objectKey, smallKey: memoryItem.smallKey, stop: memoryItem.stop, takenAt: memoryItem.takenAt,
  publicOkAt: memoryItem.publicOkAt, publicOkAi: memoryItem.publicOkAi, hiddenFromStory: memoryItem.hiddenFromStory,
  leftAt: groupMember.leftAt, themeSlug: groupPlan.themeSlug, onDate: groupPlan.onDate, endsOn: groupPlan.endsOn, planMadeAt: groupPlan.createdAt, surprise: groupPlan.surprise,
  occasion: theme.name
}
const allowed = () => getAdminDB().select(COLUMNS).from(memoryItem)
  .innerJoin(memoryMember, eq(memoryMember.id, memoryItem.memberId))
  .innerJoin(groupPlan, eq(groupPlan.id, memoryItem.groupId))
  .leftJoin(groupMember, eq(groupMember.id, memoryMember.groupMemberId))
  .leftJoin(theme, eq(theme.slug, groupPlan.themeSlug))
  .$dynamic()
export type AllowedPhoto = Awaited<ReturnType<typeof allowed>>[number]

async function whyNot(p: AllowedPhoto, afterDays: number): Promise<string | null> {
  const facts: PhotoFacts = { ...p, adderLeft: !!p.leftAt, albumOpen: (await albumStateOf({ onDate: p.onDate, endsOn: p.endsOn, createdAt: p.planMadeAt })).state === 'open' }
  return whyNotPhoto(facts, { today: albumToday(), afterDays })
}

/**
 * One photo as it stands now, or why it can't be used. `afterDays` only where
 * one enters the queue: once in, a longer wait set later doesn't push it out.
 */
export async function photoNow(id: string, afterDays = 0): Promise<{ photo: AllowedPhoto } | { why: string }> {
  // An id that was never allowed gets the same answer as one that isn't there: a staff page says nothing about an album
  const [photo] = await allowed().where(and(eq(memoryItem.id, id), isNotNull(memoryItem.publicOkAt))).limit(1)
  if (!photo) return { why: 'Whoever added it took it back or removed it, or its album has ended.' }
  const why = await whyNot(photo, afterDays)
  return why ? { why } : { photo }
}

/** The allowed photos nothing is written for yet, newest yes first, and how many more wait for their trip to be over */
export async function photosToWrite(afterDays: number, most = 60) {
  const rows = await allowed().leftJoin(contentItem, and(eq(contentItem.memoryItemId, memoryItem.id), ne(contentItem.status, 'off')))
    .where(and(isNotNull(memoryItem.publicOkAt), eq(memoryItem.hiddenFromStory, false), isNull(contentItem.id))).orderBy(sql`${memoryItem.publicOkAt} desc`).limit(500)
  const ready: AllowedPhoto[] = []
  let early = 0
  for (const p of rows) {
    if (!await whyNot(p, afterDays)) ready.push(p)
    else if (!await whyNot(p, -36_500)) early++
  }
  return { photos: ready.slice(0, most), more: Math.max(0, ready.length - most), early }
}

/** The first names of the people on the trip, while the plan keeps them: no words may hold one */
export async function namesOnTrip(p: Pick<AllowedPhoto, 'groupId' | 'surprise'>): Promise<string[]> {
  const db = getAdminDB()
  // The list too: people somebody else put down, children among them
  const [members, listed] = await Promise.all([db.select({ name: groupMember.firstName }).from(groupMember).where(eq(groupMember.groupId, p.groupId)), db.select({ name: groupTraveller.firstName }).from(groupTraveller).where(eq(groupTraveller.groupId, p.groupId))])
  return [...new Set([...[...members, ...listed].map(r => r.name), p.surprise?.forName].filter((n): n is string => !!n && n !== 'Guest'))]
}

/** What is on sale at the stop it was taken at; null when it was at none, or it isn't on sale any more */
export async function placeOfPhoto(stop: string | null) {
  if (!stop) return null
  const [row] = await getAdminDB().select({ slug: product.slug, kind: product.kind, name: product.name, description: product.description, included: product.included })
    .from(product).where(and(eq(product.slug, stop), eq(product.status, 'published'), ne(product.inStay, 'only'))).limit(1)
  return row ?? null
}

/** An allowed photo's bytes from the album's own store */
export const photoBytes = async (p: Pick<AllowedPhoto, 'objectKey' | 'smallKey'>, small = false) => (await memoryStorage()).read(small && p.smallKey ? p.smallKey : p.objectKey)

/** What an item is once it is out of the queue: nothing written, and nothing about who is in the picture */
export const GONE = { status: 'off' as const, words: {}, edited: null, note: null, shows: null, people: null, peopleWhere: null }

/**
 * Whoever added it took it back, or someone on the trip marked it Not in our
 * story: what was written for it goes, words and all, ready or not. Its
 * approval never held them, and one still waiting finds nothing to do.
 */
export async function stopContentFor(memoryItemId: string) {
  await getAdminDB().update(contentItem).set(GONE).where(and(eq(contentItem.memoryItemId, memoryItemId), ne(contentItem.status, 'off')))
}

/** Each night, with the albums' own job: the words for photos whose adder has left the plan. They were out of use the moment they left (`photoNow()`) */
export async function clearLeaversContent(): Promise<number> {
  const db = getAdminDB()
  const left = db.select({ id: memoryItem.id }).from(memoryItem).innerJoin(memoryMember, eq(memoryMember.id, memoryItem.memberId)).innerJoin(groupMember, eq(groupMember.id, memoryMember.groupMemberId)).where(isNotNull(groupMember.leftAt))
  return (await db.update(contentItem).set(GONE).where(and(ne(contentItem.status, 'off'), inArray(contentItem.memoryItemId, left))).returning({ id: contentItem.id })).length
}
