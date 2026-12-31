import { createHash, randomBytes } from 'node:crypto'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { rulesAsMade } from '../../../shared/shared/utils/ruleSettings'
import { MEMORY_RULES } from '../../shared/utils/memoryRules'
import { mayAskPhotoUse } from '../../shared/utils/contentQueueYes'
import { CONTENT_QUEUE_RULES } from '../../shared/utils/contentQueueRules'
import { albumLimitsOf, type AlbumLimits, type MemoryRules } from '../../shared/utils/memoryLimits'
import type { H3Event } from 'h3'
import { and, asc, count, desc, eq, inArray, isNull, max, notInArray, sql } from 'drizzle-orm'
import { groupMember, groupPlan, memoryHeart, memoryItem, memoryKey, memoryMember, organization, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { GROUP_CODE, faceLetters } from '../../../groups/shared/utils/groupPlan'
import { retentionOf } from '../../../booking/server/utils/retentionPeriods'
import { ALBUM_COOKIE, ALBUM_KEY, MEMORY_KEY_HEADER, albumCookiePaths, albumState, clipLength, creditName } from '../../shared/utils/memories'

/**
 * Memories (#133, D208 to D211, D240 to D243): finding the album and the
 * member behind a request, issuing album keys, and the view the page shows.
 * Nobody without an album key of this album reads anything: no key is 401,
 * a key of another album (or of none) is 404, the same as a code that
 * doesn't exist, so a stranger can't tell an album is there. No sys-admin,
 * host or partner route reads an album (D208). Logs carry counts only.
 */

export const hashAlbumKey = (key: string) => createHash('sha256').update(`album:${key}`).digest('hex')
export const newAlbumKey = () => randomBytes(32).toString('base64url')
export const albumToday = (now = new Date()) => now.toISOString().slice(0, 10)

export const albumNotFound = () => createError({ statusCode: 404, statusMessage: 'Not found' })
export const albumNoKey = () => createError({ statusCode: 401, statusMessage: 'Unauthorized' })

export type AlbumGroup = Pick<typeof groupPlan.$inferSelect, 'id' | 'code' | 'themeSlug' | 'plan' | 'onDate' | 'endsOn' | 'forgottenAt' | 'surprise' | 'memoryRules' | 'createdAt'>
export interface AlbumMember {
  id: string
  role: 'organiser' | 'member'
  groupMemberId: string | null
  /** The guest of honour of a surprise, let in by an organiser's invite (D258) */
  honour: boolean
}
export interface Album { group: AlbumGroup, me: AlbumMember, state: ReturnType<typeof albumState> }

/** The album key a request carries: the header on a change (D241), the header or the album's cookie on a read */
export function keyOf(event: H3Event, opts: { cookie: boolean }): string | null {
  const header = String(getRequestHeader(event, MEMORY_KEY_HEADER) ?? '')
  if (ALBUM_KEY.test(header)) return header
  if (!opts.cookie) return null
  const cookie = String(getCookie(event, ALBUM_COOKIE) ?? '')
  return ALBUM_KEY.test(cookie) ? cookie : null
}

/** The group behind a code, whatever its age (the album outlives D160's days); null for no such plan */
const albumGroupColumns = { id: groupPlan.id, code: groupPlan.code, themeSlug: groupPlan.themeSlug, plan: groupPlan.plan, onDate: groupPlan.onDate, endsOn: groupPlan.endsOn, forgottenAt: groupPlan.forgottenAt, surprise: groupPlan.surprise, memoryRules: groupPlan.memoryRules, createdAt: groupPlan.createdAt }

/** Where a group's album is today, kept the months in force when the plan was shared (#664, D282) */
export const albumStateOf = async (g: Pick<AlbumGroup, 'onDate' | 'endsOn' | 'createdAt'>) =>
  albumState(g.onDate, g.endsOn, albumToday(), (await retentionOf(g.createdAt)).albumMonths)

/** The group behind an album's plan id (an invite's, D258) */
export async function albumGroupById(id: string): Promise<AlbumGroup | null> {
  const [g] = await getAdminDB().select(albumGroupColumns).from(groupPlan).where(eq(groupPlan.id, id)).limit(1)
  return g ?? null
}

/**
 * The limits an album was made under (#662, D276): kept with its first photo
 * or clip (`group_plan.memory_rules`); an album filled before then reads as
 * the defaults (the code's values then); an empty one, System's now.
 */
export async function albumRules(g: Pick<AlbumGroup, 'id' | 'memoryRules'>): Promise<MemoryRules> {
  if (g.memoryRules) return rulesAsMade(MEMORY_RULES, g.memoryRules)
  const [row] = await getAdminDB().select({ n: count() }).from(memoryItem).where(eq(memoryItem.groupId, g.id))
  return (row?.n ?? 0) > 0 ? { ...MEMORY_RULES.defaults } : await rulesNow(MEMORY_RULES)
}

export async function albumGroup(code: string): Promise<AlbumGroup | null> {
  if (!GROUP_CODE.test(code)) return null
  const [g] = await getAdminDB().select(albumGroupColumns)
    .from(groupPlan).where(eq(groupPlan.code, code)).limit(1)
  return g ?? null
}

/**
 * The member behind a request, for every album route (D27: authorised
 * first). No key: 401. A key that isn't this album's, a member who left the
 * plan, a code that doesn't exist, an album not open yet or ended: 404, all
 * alike. Changes (`write`) need the key in the header, never the cookie
 * alone, so another site can't make a phone's browser change its album.
 */
export async function requireAlbum(event: H3Event, opts: { write?: boolean } = {}): Promise<Album> {
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  const code = String(getRouterParam(event, 'code') ?? '')
  const key = keyOf(event, { cookie: !opts.write })
  if (!key) throw albumNoKey()
  if (!GROUP_CODE.test(code)) throw albumNotFound()
  const db = getAdminDB()
  const [row] = await db.select({
    id: memoryMember.id, role: memoryMember.role, groupMemberId: memoryMember.groupMemberId, honour: memoryMember.honour,
    liveRole: groupMember.role, leftAt: groupMember.leftAt,
    g: albumGroupColumns
  }).from(memoryKey)
    .innerJoin(memoryMember, eq(memoryMember.id, memoryKey.memberId))
    .innerJoin(groupPlan, eq(groupPlan.id, memoryMember.groupId))
    .leftJoin(groupMember, eq(groupMember.id, memoryMember.groupMemberId))
    .where(and(eq(memoryKey.keyHash, hashAlbumKey(key)), eq(groupPlan.code, code))).limit(1)
  // Leaving the plan ends the album too (D240): only people on the trip see it
  if (!row || row.leftAt) throw albumNotFound()
  const state = await albumStateOf(row.g)
  if (state.state !== 'open') throw albumNotFound()
  // The group's role while the plan keeps it (an organiser made later counts); the copy taken at issue after that.
  // The guest of honour is never an organiser (D258)
  const role = !row.honour && (row.liveRole ?? row.role) === 'organiser' ? 'organiser' : 'member'
  return { group: row.g, me: { id: row.id, role, groupMemberId: row.groupMemberId, honour: row.honour }, state }
}

/** The album's cookie on its two paths, until the day after the album ends (D241). Browsers cap a cookie at 400 days */
export function setAlbumCookies(event: H3Event, code: string, key: string, keptUntil: string) {
  const expires = new Date(Date.parse(`${keptUntil}T23:59:59Z`) + 86_400_000)
  const secure = getRequestProtocol(event, { xForwardedProto: true }) === 'https'
  for (const path of albumCookiePaths(code)) setCookie(event, ALBUM_COOKIE, key, { path, httpOnly: true, sameSite: 'strict', secure, expires })
}

/** Phones a person may open the album on at once (D243); a sixth retires the oldest */
export const MEMBER_MAX_KEYS = 5

/**
 * Whether a group member was on the trip (D243): they joined the plan by the
 * end of its last day. Someone who joins from a forwarded link afterwards is
 * not, and gets no album key.
 */
export const onTheTrip = (gm: { createdAt: Date }, endsOn: string) => gm.createdAt.getTime() <= Date.parse(`${endsOn}T23:59:59.999Z`)

/**
 * Issue an album key to a group member's phone (D210, D243): the first time
 * they open the album there, and again when that phone has lost its key and
 * comes back from the group page with its group token. Each phone has its
 * own key; a new one never stops another phone's, except that over
 * MEMBER_MAX_KEYS the oldest goes. The role is copied from the group now.
 */
export async function issueKey(groupId: string, gm: { id: string, role: string }): Promise<{ key: string, memberId: string }> {
  const key = newAlbumKey()
  const role = gm.role === 'organiser' ? 'organiser' : 'member'
  const db = getAdminDB()
  const [row] = await db.insert(memoryMember).values({ groupId, groupMemberId: gm.id, role })
    .onConflictDoUpdate({ target: [memoryMember.groupId, memoryMember.groupMemberId], set: { role, updatedAt: new Date() } })
    .returning({ id: memoryMember.id })
  await addPhoneKey(db, row!.id, key)
  return { key, memberId: row!.id }
}

type Db = Pick<ReturnType<typeof getAdminDB>, 'insert' | 'select' | 'delete'>
/** One more phone's key for an album member; over MEMBER_MAX_KEYS the oldest goes (D243) */
export async function addPhoneKey(db: Db, memberId: string, key: string) {
  await db.insert(memoryKey).values({ memberId, keyHash: hashAlbumKey(key) })
  const keep = db.select({ id: memoryKey.id }).from(memoryKey).where(eq(memoryKey.memberId, memberId)).orderBy(desc(memoryKey.createdAt)).limit(MEMBER_MAX_KEYS)
  await db.delete(memoryKey).where(and(eq(memoryKey.memberId, memberId), notInArray(memoryKey.id, keep)))
}

/** The invite's token (D258): 16 random bytes, 22 characters; only its hash is kept */
export const INVITE_TOKEN = /^[\w-]{22}$/
export const newInviteToken = () => randomBytes(16).toString('base64url')
export const hashInviteToken = (t: string) => createHash('sha256').update(`album-invite:${t}`).digest('hex')

/** A cheap stamp of everything the wall shows, for `?since=`: items, their marks and hearts */
export async function albumStamp(groupId: string): Promise<string> {
  const db = getAdminDB()
  const [[i], [h]] = await Promise.all([
    db.select({ n: count(), at: max(memoryItem.updatedAt) }).from(memoryItem).where(eq(memoryItem.groupId, groupId)),
    db.select({ n: count(), at: max(memoryHeart.createdAt) }).from(memoryHeart).innerJoin(memoryItem, eq(memoryItem.id, memoryHeart.itemId)).where(eq(memoryItem.groupId, groupId))
  ])
  return createHash('sha256').update(`${i?.n}:${i?.at?.toISOString() ?? ''}:${h?.n}:${h?.at?.toISOString() ?? ''}`).digest('base64url').slice(0, 16)
}

export interface AlbumItemView {
  id: string
  kind: 'photo' | 'clip'
  /** The album member who added it, and their credit */
  by: string
  byName: string
  face: string
  takenAt: string
  /** 14:32 · Island cruise */
  when: string
  stop: string | null
  length: string
  seconds: number | null
  width: number | null
  height: number | null
  hasSmall: boolean
  /** group: the people's own; partner: the photographer's set (#587) */
  shelf: 'group' | 'partner'
  hearts: number
  hearted: boolean
  hidden: boolean
  /** May this member clear Not in our story / remove it */
  canUnhide: boolean
  canRemove: boolean
  /** Whoever added it said it may be used publicly (#1101, D512): everyone on the trip sees that, so any of them can stop it */
  publicOk: boolean
  /** May this member say so, or take it back */
  canAllow: boolean
  canTakeBack: boolean
  /** Told to whoever added it, in place of the question: someone else marked it Not in our story (never who) */
  publicStopped: boolean
}

export interface AlbumView {
  code: string
  title: string
  theme: string
  tokens: Record<string, unknown> | null
  date: string
  endsOn: string
  keptUntil: string
  /** How many people are on the trip (the plan's members, D240, and the guest of honour once invited in, D258) */
  people: number
  faces: { id: string, face: string, name: string }[]
  me: { id: string, organiser: boolean, honour: boolean, added: number, left: number, showPartner: boolean }
  /** What this album takes (#662, D276): the limits it was made under */
  limits: AlbumLimits
  /** The photographer's set (#587): who and how many; its items are in `items` with shelf 'partner' */
  partner: { name: string, count: number } | null
  /** For an organiser of a surprise (D258): the guest of honour's first name and whether they've opened the album */
  honour: { name: string, inAlbum: boolean } | null
  items: AlbumItemView[]
  stamp: string
}

/** Everything the album page needs, for this member */
export async function albumView(a: Album): Promise<AlbumView> {
  const db = getAdminDB()
  const g = a.group
  const limits = albumLimitsOf(await albumRules(g))
  const [[t], groupPeople, members, items, hearts, stamp, queue] = await Promise.all([
    db.select({ name: theme.name, tokens: theme.tokens }).from(theme).where(eq(theme.slug, g.themeSlug)).limit(1),
    db.select({ id: groupMember.id, firstName: groupMember.firstName }).from(groupMember).where(and(eq(groupMember.groupId, g.id), isNull(groupMember.leftAt))).orderBy(asc(groupMember.createdAt)),
    db.select({ id: memoryMember.id, groupMemberId: memoryMember.groupMemberId, honour: memoryMember.honour, showPartner: memoryMember.showPartnerInMain, partnerName: organization.name, firstName: groupMember.firstName, leftAt: groupMember.leftAt })
      .from(memoryMember).leftJoin(groupMember, eq(groupMember.id, memoryMember.groupMemberId))
      .leftJoin(organization, eq(organization.id, memoryMember.partnerOrganizationId)).where(eq(memoryMember.groupId, g.id)),
    // Both shelves: the page shows the photographer's set on its own shelf, or on the wall for someone who asked (#587)
    db.select().from(memoryItem).where(eq(memoryItem.groupId, g.id)).orderBy(desc(memoryItem.takenAt)),
    db.select({ itemId: memoryHeart.itemId, memberId: memoryHeart.memberId }).from(memoryHeart).innerJoin(memoryItem, eq(memoryItem.id, memoryHeart.itemId)).where(eq(memoryItem.groupId, g.id)),
    albumStamp(g.id),
    rulesNow(CONTENT_QUEUE_RULES)
  ])
  // The guest of honour is credited by the surprise's first name while the plan keeps it (D180, D258)
  const nameOf = (m: typeof members[number]) => creditName(m.honour ? g.surprise?.forName ?? null : m.leftAt ? null : m.firstName)
  const people = members.filter(m => !m.partnerName)
  const names = people.map(nameOf)
  const person = new Map(members.map((m) => {
    // The photographer is credited by their business's name (#587)
    if (m.partnerName) return [m.id, { name: m.partnerName, face: faceLetters(m.partnerName, [m.partnerName]) }]
    const name = nameOf(m)
    return [m.id, { name, face: name === 'a friend' ? '·' : faceLetters(name, names) }]
  }))
  const labels = new Map(g.plan.stops.map(s => [s.product, s.label]))
  const organiser = a.me.role === 'organiser'
  const view: AlbumItemView[] = items.map((i) => {
    const mine = hearts.filter(h => h.itemId === i.id)
    const p = person.get(i.memberId) ?? { name: 'a friend', face: '·' }
    const stopLabel = i.stop ? labels.get(i.stop) ?? null : null
    const clock = i.takenAt.toISOString().slice(11, 16)
    return {
      id: i.id,
      kind: i.kind as 'photo' | 'clip',
      by: i.memberId,
      byName: p.name,
      face: p.face,
      takenAt: i.takenAt.toISOString(),
      when: stopLabel ? `${clock} · ${stopLabel}` : clock,
      stop: stopLabel,
      length: i.kind === 'clip' ? clipLength(i.seconds) : '',
      seconds: i.seconds,
      width: i.width,
      height: i.height,
      hasSmall: !!i.smallKey,
      shelf: i.shelf === 'partner' ? 'partner' : 'group',
      hearts: mine.length,
      hearted: mine.some(h => h.memberId === a.me.id),
      hidden: i.hiddenFromStory,
      canUnhide: i.hiddenFromStory && (organiser || i.hiddenBy === a.me.id),
      canRemove: i.shelf === 'group' && (organiser || i.memberId === a.me.id),
      publicOk: !!i.publicOkAt,
      canAllow: !i.publicOkAt && mayAskPhotoUse({ kind: i.kind, shelf: i.shelf, hidden: i.hiddenFromStory, stopped: i.publicNoBy.length > 0, mine: i.memberId === a.me.id, themeSlug: g.themeSlug, on: queue.switch === 'on' }),
      canTakeBack: !!i.publicOkAt && i.memberId === a.me.id,
      publicStopped: queue.switch === 'on' && !i.hiddenFromStory && i.publicNoBy.length > 0 && i.memberId === a.me.id
    }
  })
  // Faces for "tap a face": everyone who has added something, in the order they joined the album
  const own = items.filter(i => i.shelf === 'group')
  const adders = new Set(own.map(i => i.memberId))
  const faces = people.filter(m => adders.has(m.id)).map(m => ({ id: m.id, ...person.get(m.id)! }))
  const added = own.filter(i => i.memberId === a.me.id).length
  const honourIn = members.some(m => m.honour)
  const set = items.filter(i => i.shelf === 'partner')
  // One shelf for the trip's photographers: usually one; more are named together
  const photographer = set.length ? [...new Set(set.map(i => person.get(i.memberId)?.name ?? 'Your photographer'))].join(' and ') : null
  return {
    code: g.code,
    title: g.plan.name || t?.name || 'Our trip',
    theme: g.themeSlug,
    tokens: (t?.tokens as Record<string, unknown> | undefined) ?? null,
    date: g.onDate,
    endsOn: g.endsOn,
    keptUntil: a.state.keptUntil,
    people: Math.max(groupPeople.length + (honourIn ? 1 : 0), 1),
    faces,
    me: { id: a.me.id, organiser, honour: a.me.honour, added, left: Math.max(0, limits.member - added), showPartner: !!members.find(m => m.id === a.me.id)?.showPartner },
    limits,
    partner: photographer ? { name: photographer, count: set.length } : null,
    honour: organiser && g.surprise?.forName ? { name: g.surprise.forName, inAlbum: honourIn } : null,
    items: view,
    stamp
  }
}

/** One item of this album, or 404 (another album's id is not found) */
export async function albumItem(groupId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw albumNotFound()
  const [row] = await getAdminDB().select().from(memoryItem).where(and(eq(memoryItem.id, id), eq(memoryItem.groupId, groupId))).limit(1)
  if (!row) throw albumNotFound()
  return row
}

/** How many items a member and the whole album hold now (D209's limits) */
export async function itemCounts(db: Pick<ReturnType<typeof getAdminDB>, 'select'>, groupId: string, memberId: string) {
  const [r] = await db.select({
    // The group's 300 counts the group's own shelf only; the photographer's set has its own limit (#587)
    group: sql<number>`count(*) filter (where ${memoryItem.shelf} = 'group')::int`,
    member: sql<number>`count(*) filter (where ${memoryItem.memberId} = ${memberId})::int`
  }).from(memoryItem).where(eq(memoryItem.groupId, groupId))
  return { group: Number(r?.group ?? 0), member: Number(r?.member ?? 0) }
}

/** Every item id of these albums, for the nightly job */
export const albumItemIds = (groupIds: string[]) => groupIds.length
  ? getAdminDB().select({ id: memoryItem.id, groupId: memoryItem.groupId }).from(memoryItem).where(inArray(memoryItem.groupId, groupIds))
  : Promise.resolve([])

