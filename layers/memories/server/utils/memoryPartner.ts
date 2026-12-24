import type { H3Event } from 'h3'
import { and, asc, eq, sql } from 'drizzle-orm'
import { memoryItem, memoryMember } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requirePartnerAccess } from '../../../booking/server/utils/partnerPortal'
import { albumGroupById, albumNotFound, albumStateOf, type Album } from './memoryData'

/**
 * The photographer's set (#587, D208's second slice), from the partner's
 * side. A partner is the trip's photographer when it supplies a stop whose
 * product **delivers photos** (Catalogue, a product's page) on a paid booking
 * made from a shared plan (D180's `group_plan_id`). It adds its set while the
 * album is open and takes back its own; it never sees the group's photos,
 * names, numbers or the plan's link. Owners and admins add and take back;
 * members only look (as on the day, D207).
 */

interface SetRow { line_id: string, code: string, label: string, on_date: string, group_id: string, trip_on: string, ends_on: string, shared_at: Date | string, count: number, booked: boolean }

/**
 * Its stops that deliver photos to a group's album, newest first; one line
 * when `lineId` is given. A stop counts while its booking is confirmed or
 * later and the stop isn't declined or cancelled; a stop the partner already
 * added to stays listed whatever happens to the booking, so it can still see
 * and take back its own (only adding needs the booking to stand).
 */
async function setRows(partnerId: string, lineId?: string): Promise<SetRow[]> {
  return (await getAdminDB().execute(sql`
    select l.id as line_id, b.code, l.label, l.on_date::text as on_date, gp.id as group_id, gp.on_date::text as trip_on, gp.ends_on::text as ends_on, gp.created_at as shared_at,
      (select count(*)::int from memory_item i where i.group_id = gp.id and i.supplier_organization_id = ${partnerId}::uuid) as count,
      (b.status in ('confirmed', 'balance_due', 'paid', 'completed') and l.status not in ('declined', 'cancelled')) as booked
    from booking_line l
    join booking b on b.id = l.booking_id
    join product p on p.id = l.product_id
    join group_plan gp on gp.id = b.group_plan_id
    where l.supplier_organization_id = ${partnerId}::uuid and b.organization_id <> ${partnerId}::uuid and p.delivers_photos
      and ((b.status in ('confirmed', 'balance_due', 'paid', 'completed') and l.status not in ('declined', 'cancelled'))
        or exists (select 1 from memory_item i where i.group_id = gp.id and i.supplier_organization_id = ${partnerId}::uuid))
      ${lineId ? sql`and l.id = ${lineId}::uuid` : sql``}
    order by gp.on_date desc, b.code
    limit 100`)).rows as unknown as SetRow[]
}

export interface PhotoSet {
  lineId: string
  code: string
  label: string
  onDate: string
  /** before: the album opens on the trip's first day; open; ended: kept no more */
  state: 'before' | 'open' | 'ended'
  /** The stop still stands (the booking confirmed or later, the stop not declined or cancelled): only then can they add */
  booked: boolean
  opensOn: string
  keptUntil: string
  count: number
}

const toSet = async (r: SetRow): Promise<PhotoSet> => {
  const s = await albumStateOf({ onDate: r.trip_on, endsOn: r.ends_on, createdAt: new Date(r.shared_at) })
  return { lineId: r.line_id, code: r.code, label: r.label, onDate: r.on_date, state: s.state, booked: !!r.booked, opensOn: r.trip_on, keptUntil: s.keptUntil, count: Number(r.count) }
}

/**
 * The partner's own people only (D208: no sys-admin screen shows an album's
 * photos, so a sys-admin who isn't one of them is refused); owners and admins
 * to change a set.
 */
export async function requirePhotographer(event: H3Event, opts: { write?: boolean } = {}) {
  const access = await requirePartnerAccess(event, { answer: opts.write })
  if (!access.role) throw createError({ statusCode: 403, statusMessage: 'Only the partner\'s own people can see its photos' })
  return access
}

/** Every set this partner can deliver or has delivered */
export async function partnerPhotoSets(partnerId: string): Promise<PhotoSet[]> {
  return await Promise.all((await setRows(partnerId)).map(toSet))
}

/**
 * One set for a route: the partner's access first (D27; owners and admins to
 * change it), then the line, which must be theirs and deliver photos to a
 * group's album, else 404. `album` is set while the album is open, for adding.
 */
export async function requirePhotoSet(event: H3Event, opts: { write?: boolean } = {}) {
  const access = await requirePhotographer(event, opts)
  setHeader(event, 'cache-control', 'private, no-store')
  const lineId = String(getRouterParam(event, 'line') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(lineId)) throw albumNotFound()
  const [row] = await setRows(access.org.id, lineId)
  if (!row) throw albumNotFound()
  return { access, set: await toSet(row), groupId: row.group_id }
}

/** The photographer's album member for this trip: made the first time they add (no key, ever) */
export async function partnerAlbum(groupId: string, partnerId: string): Promise<Album> {
  const g = await albumGroupById(groupId)
  if (!g) throw albumNotFound()
  const state = await albumStateOf(g)
  if (state.state !== 'open') throw createError({ statusCode: 409, statusMessage: state.state === 'before' ? `The group's album opens on the trip's first day, ${g.onDate}.` : 'This album has ended.' })
  const db = getAdminDB()
  const [row] = await db.insert(memoryMember).values({ groupId, partnerOrganizationId: partnerId, role: 'member' })
    .onConflictDoUpdate({ target: [memoryMember.groupId, memoryMember.partnerOrganizationId], set: { updatedAt: new Date() } })
    .returning({ id: memoryMember.id })
  return { group: g, me: { id: row!.id, role: 'member', groupMemberId: null, honour: false }, state }
}

/** The partner's own items in this trip's album, never the group's */
export async function partnerItems(groupId: string, partnerId: string) {
  return getAdminDB().select({ id: memoryItem.id, kind: memoryItem.kind, takenAt: memoryItem.takenAt, seconds: memoryItem.seconds, hasSmall: sql<boolean>`${memoryItem.smallKey} is not null` })
    .from(memoryItem).where(and(eq(memoryItem.groupId, groupId), eq(memoryItem.supplierOrganizationId, partnerId))).orderBy(asc(memoryItem.takenAt))
}

/** One of the partner's own items, or 404 (the group's items are never found here) */
export async function partnerItem(groupId: string, partnerId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw albumNotFound()
  const [row] = await getAdminDB().select().from(memoryItem)
    .where(and(eq(memoryItem.id, id), eq(memoryItem.groupId, groupId), eq(memoryItem.supplierOrganizationId, partnerId))).limit(1)
  if (!row) throw albumNotFound()
  return row
}
