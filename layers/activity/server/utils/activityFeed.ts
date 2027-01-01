import { and, desc, eq, gte, inArray, lt, not, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { activityEvent, corporateAccount, organization, partnerListing, partnership, product, stayUnit, user, vehicle } from '../../../../server/database/schema'
import { getAdminDB } from '../../../../server/utils/db-admin'
import type { ActivityActorKind, ActivityKind, ActivityOutcome } from '../../shared/utils/activity'
import { isActivityId } from '../../shared/utils/activity'
import { activityGroups, dayAfter, type ActivityLine } from '../../shared/utils/activityPage'
import { activityWho, withoutTwice } from '../../shared/utils/activityWords'

/**
 * Settings → Activity (#991, D403): what a host or a partner may read of the
 * event log. `mayRead()` is the only way in, and says the same as the table's
 * policies (0127): its own events, and those it is named on as the supplier.
 * Names are looked up now, not kept: a person's only for their own
 * organisation, a partner's as its business, the host's as "the host".
 */
export interface ActivityOrg { id: string, isHost: boolean, isPartner: boolean }
export interface ActivityFilter { group?: string, who?: string, from?: string, to?: string, q?: string }

export const ACTIVITY_PAGE = 50
/** One file's most lines: more is refused, never cut short without a word */
export const ACTIVITY_CSV_MOST = 10_000

export const viewOf = (org: ActivityOrg): 'host' | 'partner' => org.isPartner && !org.isHost ? 'partner' : 'host'

const mayRead = (org: ActivityOrg): SQL => and(eq(activityEvent.level, 'tenant'), or(eq(activityEvent.organizationId, org.id), eq(activityEvent.supplierOrganizationId, org.id)))!

const aPerson = sql`${activityEvent.actorKind} in ('user', 'partner')`
/** Someone acting for this organisation, or on its own events for nobody else: the rest are somebody else's people, never named or found by person */
const byItsOwn = (org: ActivityOrg): SQL => sql`(${aPerson} and (coalesce(${activityEvent.actorOrganizationId} = ${org.id}::uuid, false) or (${activityEvent.actorOrganizationId} is null and ${activityEvent.actorKind} = 'user' and ${activityEvent.organizationId} = ${org.id}::uuid)))`
/** 82Brands' staff, unless they are in the team they acted for */
const byPlatform: SQL = sql`(${aPerson} and exists (select 1 from "user" su where su.id = ${activityEvent.actorUserId} and su.role = 'sys-admin')
  and not exists (select 1 from member sm where sm.user_id = ${activityEvent.actorUserId} and sm.organization_id = coalesce(${activityEvent.actorOrganizationId}, ${activityEvent.organizationId})))`

/** What was typed in the search: a booking's code, its start or its second half, a payment or payout, or words in a product's name */
async function about(org: ActivityOrg, q: string): Promise<SQL> {
  const db = getAdminDB()
  const like = q.replace(/[\\%_]/g, c => `\\${c}`)
  const products = await db.select({ id: product.id, slug: product.slug }).from(product)
    .where(and(or(eq(product.organizationId, org.id), eq(product.supplierOrganizationId, org.id)), sql`${product.name} ilike ${`%${like}%`}`)).limit(200)
  const slugs = products.map(p => p.slug)
  return or(
    sql`${activityEvent.bookingCode} like ${`${like.toUpperCase()}%`}`,
    sql`${activityEvent.bookingCode} like ${`%-${like.toUpperCase()}%`}`,
    inArray(activityEvent.paymentReference, [q, q.toUpperCase()]),
    inArray(activityEvent.subjectId, [q, q.toUpperCase()]),
    ...(products.length
      ? [
          and(eq(activityEvent.subjectType, 'product'), inArray(activityEvent.subjectId, [...products.map(p => p.id), ...slugs])),
          inArray(sql`${activityEvent.facts}->>'product'`, slugs)
        ]
      : [])
  )!
}

async function filtered(org: ActivityOrg, f: ActivityFilter): Promise<SQL> {
  const parts: SQL[] = [mayRead(org)]
  const g = activityGroups(viewOf(org)).find(x => x.key === f.group)
  if (g) {
    const kinds = inArray(activityEvent.kind, g.kinds)
    parts.push(g.also ? or(kinds, sql`${activityEvent.action} ~ ${g.also.source}`)! : g.not ? and(kinds, not(sql`${activityEvent.action} ~ ${g.not.source}`))! : kinds)
  }
  if (f.who === 'site') parts.push(inArray(activityEvent.actorKind, ['job', 'system']))
  else if (f.who === 'guest') parts.push(inArray(activityEvent.actorKind, ['guest', 'agent']))
  else if (f.who === 'platform') parts.push(byPlatform)
  else if (f.who === 'other') parts.push(sql`${aPerson} and not ${byItsOwn(org)} and not ${byPlatform}`)
  else if (isActivityId(f.who)) parts.push(eq(activityEvent.actorUserId, f.who), byItsOwn(org), not(byPlatform))
  if (f.from) parts.push(gte(activityEvent.at, new Date(`${f.from}T00:00:00Z`)))
  if (f.to) parts.push(lt(activityEvent.at, new Date(dayAfter(f.to))))
  if (f.q) parts.push(await about(org, f.q))
  return and(...parts)!
}

export const platformName = async (): Promise<string | null> => (await getAdminDB().select({ name: organization.name }).from(organization).where(eq(organization.isPlatform, true)).limit(1))[0]?.name ?? null

/** The people to choose from: the team now, and whoever left it since the log began */
export async function activityPeople(org: ActivityOrg): Promise<Array<{ id: string, name: string }>> {
  const r = await getAdminDB().execute(sql`
    select u.id, u.name from "user" u where u.id in (
      select m.user_id from member m where m.organization_id = ${org.id}::uuid
      union select (e.facts->>'person')::uuid from activity_event e where e.organization_id = ${org.id}::uuid and e.level = 'tenant' and e.action = 'team.left' and e.facts ? 'person')
    order by lower(u.name), u.id`)
  return r.rows as Array<{ id: string, name: string }>
}

/** Newest first; `after` is the last line already shown */
export async function activityFeed(org: ActivityOrg, f: ActivityFilter, page: { limit: number, after?: string }): Promise<{ lines: ActivityLine[], next: string | null }> {
  const db = getAdminDB()
  const actedFor = alias(organization, 'acted_for')
  const found = await db.select({
    id: activityEvent.id, at: activityEvent.at, kind: activityEvent.kind, action: activityEvent.action, outcome: activityEvent.outcome,
    organizationId: activityEvent.organizationId, supplierId: activityEvent.supplierOrganizationId, subjectType: activityEvent.subjectType, subjectId: activityEvent.subjectId,
    facts: activityEvent.facts, change: activityEvent.change, bookingCode: activityEvent.bookingCode, paymentReference: activityEvent.paymentReference,
    actorKind: activityEvent.actorKind, name: user.name, signedIn: activityEvent.actorUserId, business: actedFor.name, ours: byItsOwn(org).mapWith(Boolean), platform: byPlatform.mapWith(Boolean)
  }).from(activityEvent)
    .leftJoin(user, eq(user.id, activityEvent.actorUserId))
    .leftJoin(actedFor, eq(actedFor.id, activityEvent.actorOrganizationId))
    .where(and(
      await filtered(org, f),
      // By the row itself, so two events in one moment are neither missed nor said twice
      ...(page.after ? [sql`(${activityEvent.at}, ${activityEvent.id}) < (select a.at, a.id from activity_event a where a.id = ${page.after}::uuid)`] : [])
    ))
    .orderBy(desc(activityEvent.at), desc(activityEvent.id)).limit(page.limit + 1)
  const rows = found.slice(0, page.limit)
  const more = found.length > page.limit

  const names = await namesFor(org, rows)
  const lines = withoutTwice(rows.map(r => ({ ...r, at: r.at.toISOString() }))).map((e): ActivityLine => {
    const own = e.organizationId === org.id
    const by = whoDid(e, own, names.platform)
    return {
      id: e.id,
      at: e.at,
      kind: e.kind as ActivityKind,
      action: e.action,
      outcome: e.outcome as ActivityOutcome,
      as: own && !(org.isPartner && !org.isHost) ? 'host' : 'partner',
      by,
      details: { ...e.facts, ...(own && e.paymentReference ? { reference: e.paymentReference } : {}) },
      change: e.change,
      // The partner that answered is under Who already
      about: names.about(e).filter(a => a !== by),
      booking: own && org.isHost ? e.bookingCode : null
    }
  })
  return { lines, next: more ? rows.at(-1)!.id : null }
}

/** Who, as this organisation reads it. A partner's WhatsApp answer has no person: it is its business's */
function whoDid(e: { ours: boolean, platform: boolean, actorKind: string, signedIn: string | null, name: string | null, business: string | null }, own: boolean, platform: string | null): string | null {
  if (e.actorKind !== 'user' && e.actorKind !== 'partner') return activityWho({ kind: e.actorKind as ActivityActorKind, name: null, ours: false, role: null, partner: null, platform })
  if (e.platform) return platform
  if (e.ours) return e.signedIn ? e.name ?? 'someone no longer here' : e.business
  return own && e.actorKind === 'partner' ? e.business ?? 'the partner' : 'the host'
}

interface Named { organizationId: string | null, supplierId: string | null, subjectType: string | null, subjectId: string | null, facts: Record<string, unknown> | null, bookingCode: string | null }

/** The names of what a page's lines are about, each from its own table and only of this organisation's */
async function namesFor(org: ActivityOrg, rows: Named[]) {
  const db = getAdminDB()
  const uuids = (type: string) => [...new Set(rows.filter(r => r.subjectType === type && isActivityId(r.subjectId)).map(r => r.subjectId!))]
  const products = [...new Set(rows.flatMap(r => [r.subjectType === 'product' ? r.subjectId : null, r.facts?.product, r.facts?.swap]).filter((v): v is string => typeof v === 'string'))]
  const orgs = [...new Set([...rows.flatMap(r => [r.supplierId, r.organizationId]).filter((v): v is string => !!v), ...uuids('organization'), ...rows.map(r => r.facts?.partner).filter(isActivityId)])]
  const people = [...new Set(rows.map(r => r.facts?.person).filter(isActivityId))]
  const ids = (q: string[], run: (v: string[]) => PromiseLike<Array<{ id: string, name: string }>>) => q.length ? run(q) : Promise.resolve([])
  const [prod, businesses, deals, listings, companies, flats, cars, persons, platform, hosts] = await Promise.all([
    products.length
      ? db.select({ id: product.id, slug: product.slug, name: product.name, organizationId: product.organizationId }).from(product)
          .where(and(or(eq(product.organizationId, org.id), eq(product.supplierOrganizationId, org.id)), or(inArray(product.slug, products), inArray(product.id, products.filter(isActivityId)))))
      : [],
    ids(orgs, v => db.select({ id: organization.id, name: organization.name }).from(organization).where(inArray(organization.id, v))),
    ids(uuids('partnership'), v => db.select({ id: partnership.id, name: organization.name }).from(partnership).innerJoin(organization, eq(organization.id, partnership.partnerOrganizationId)).where(and(inArray(partnership.id, v), or(eq(partnership.hostOrganizationId, org.id), eq(partnership.partnerOrganizationId, org.id))))),
    ids(uuids('partner_listing'), v => db.select({ id: partnerListing.id, name: sql<string>`coalesce(${partnerListing.details}->>'name', '')` }).from(partnerListing).where(and(inArray(partnerListing.id, v), or(eq(partnerListing.organizationId, org.id), eq(partnerListing.partnerOrganizationId, org.id))))),
    ids(uuids('corporate_account'), v => db.select({ id: corporateAccount.id, name: corporateAccount.name }).from(corporateAccount).where(and(inArray(corporateAccount.id, v), eq(corporateAccount.organizationId, org.id)))),
    ids(uuids('stay_unit'), v => db.select({ id: stayUnit.id, name: stayUnit.label }).from(stayUnit).where(and(inArray(stayUnit.id, v), eq(stayUnit.organizationId, org.id)))),
    // A car by its make and model: never its plate (#1118)
    ids(uuids('vehicle'), v => db.select({ id: vehicle.id, name: sql<string>`${vehicle.make} || ' ' || ${vehicle.model}` }).from(vehicle).where(and(inArray(vehicle.id, v), eq(vehicle.organizationId, org.id)))),
    ids(people, v => db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, v))),
    platformName(),
    org.isPartner ? db.$count(partnership, eq(partnership.partnerOrganizationId, org.id)) : 0
  ])
  const byId = new Map([...businesses, ...deals, ...listings, ...companies, ...flats, ...cars, ...persons].map(x => [x.id, x.name]))
  const productName = (host: string | null, ref: unknown) => prod.find(p => p.organizationId === host && (p.id === ref || p.slug === ref))?.name
  return {
    platform,
    about(e: Named): string[] {
      const own = e.organizationId === org.id
      const said = [
        productName(e.organizationId, e.facts?.product),
        e.subjectType === 'product' ? productName(e.organizationId, e.subjectId) : null,
        e.bookingCode,
        e.subjectType === 'payout' && !isActivityId(e.subjectId) ? e.subjectId : null,
        ['partnership', 'partner_listing', 'corporate_account', 'stay_unit', 'vehicle'].includes(e.subjectType ?? '') || (e.subjectType === 'organization' && e.subjectId !== org.id) ? byId.get(e.subjectId ?? '') : null,
        // A person in the team, on this organisation's own events alone
        own ? byId.get(String(e.facts?.person ?? '')) : null,
        // Whose statement, on the host's own
        own ? byId.get(String(e.facts?.partner ?? '')) : null,
        // Whose stop it is, for the host; which host it is, for a partner with several
        own ? byId.get(e.supplierId ?? '') : hosts > 1 ? byId.get(e.organizationId ?? '') : null
      ]
      return [...new Set(said.filter((v): v is string => !!v))]
    }
  }
}
