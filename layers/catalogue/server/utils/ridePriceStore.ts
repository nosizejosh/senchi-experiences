import { and, asc, desc, eq, isNotNull } from 'drizzle-orm'
import { organization, rideTerms, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { emailAboutOrg, ownersAndAdmins } from '~~/server/utils/orgEmail'
import { allowRequest } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { requireTwoStep } from '../../../booking/server/utils/twoStep'
import { priceKey, typeOf } from '../../shared/utils/fleet'
import { RIDE_RULES } from '../../shared/utils/ridePriceRules'
import { rideTermsChanges, rideTermsProblem, routeCars, sameRideTerms, type EmptyShare, type RideRoute, type RideTerms } from '../../shared/utils/ridePrice'
import { fleetCars } from './fleetSale'
import { fleetSettings } from './fleetStore'
import { ownTown, ownTowns } from './ridePriceRoads'

/**
 * What an owner's trips cost (#1121, D531): read, saved, and 82Brands' yes.
 * The only writer of `ride_terms`. It is a price, so it is changed as a car's
 * is (D292, D326): a partner's waits while guests pay by the old one; a host's
 * own asks for two-step sign-in and a reason. docs/code/98-ride-prices.md
 */
type Org = typeof organization.$inferSelect
type Row = typeof rideTerms.$inferSelect
const fail = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage, data })
const historyKey = (orgId: string) => `ride.terms@${orgId}`

export async function termsRow(orgId: string): Promise<Row | null> {
  const [row] = await getAdminDB().select().from(rideTerms).where(eq(rideTerms.organizationId, orgId)).limit(1)
  return row ?? null
}

async function history(orgId: string, typeName: (key: string) => string) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, at: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy)).where(eq(settingChange.key, historyKey(orgId))).orderBy(desc(settingChange.createdAt)).limit(30)
  return rows.map(r => ({ id: r.id, at: r.at.toISOString(), by: r.by ?? 'Someone', reason: r.reason, changes: r.before ? rideTermsChanges(r.before as RideTerms, r.after as RideTerms, typeName) : [] }))
}

/** What the owner's page needs: what stands, what waits, and the cars it prices */
export async function termsView(org: Org) {
  const [row, s, rules, cars, towns] = await Promise.all([termsRow(org.id), fleetSettings(org), rulesNow(RIDE_RULES), fleetCars(getAdminDB(), [org.id]), ownTowns()])
  const typeName = (key: string) => typeOf(s.types, key).name
  const priced = new Map<string, { type: string, seats: number, price: NonNullable<typeof cars[number]['price']> }>()
  for (const c of cars) if (c.price) priced.set(`${c.type} ${c.seats} ${priceKey(c.price)}`, { type: c.type, seats: c.seats, price: c.price })
  return {
    ownYes: org.isHost, types: s.types, areas: s.areas ?? { name: '', cities: [], regions: [] }, needs: s.needs, dayFuel: s.rules.dayFuel, rules, towns,
    terms: row?.terms ?? null, asked: row?.asked ?? null, askedNote: row?.askedNote ?? null, seenAt: row?.updatedAt.toISOString() ?? null,
    /** One of each sort at each price, for trying a trip; and what a fixed price is given for */
    cars: [...priced.values()].sort((a, b) => a.seats - b.seats || a.type.localeCompare(b.type)), routeCars: routeCars(cars),
    history: await history(org.id, typeName)
  }
}

/** As the page sends it: our own towns by their id, never a point somebody typed */
export interface TermsInput { baseId: string, reachKm: number, comePercent: EmptyShare, homePercent: EmptyShare, routes: { fromId: string, toId: string, bothWays: boolean, prices: RideRoute['prices'] }[] }

async function built(org: Org, i: TermsInput): Promise<RideTerms> {
  const ids = [...new Set([i.baseId, ...i.routes.flatMap(r => [r.fromId, r.toId])])]
  const places = new Map((await Promise.all(ids.map(async id => [id, await ownTown(id)] as const))))
  const place = (id: string) => {
    const p = places.get(id)
    if (!p) throw fail(422, 'Choose each place from the list.')
    return p
  }
  const [s, rules, cars] = await Promise.all([fleetSettings(org), rulesNow(RIDE_RULES), fleetCars(getAdminDB(), [org.id])])
  const terms: RideTerms = {
    base: place(i.baseId), reachKm: i.reachKm, comePercent: i.comePercent, homePercent: i.homePercent,
    routes: i.routes.map(r => ({ from: place(r.fromId), to: place(r.toId), bothWays: r.bothWays, prices: r.prices.map(p => ({ type: p.type, seats: p.seats, pesewas: p.pesewas })) }))
  }
  const problem = rideTermsProblem(terms, rules)
  if (problem) throw fail(422, problem)
  // A price for a sort of car nobody has is a slip, unless it stood before the car went
  const had = await termsRow(org.id)
  const known = new Set([...routeCars(cars), ...[had?.terms, had?.asked].flatMap(t => t?.routes.flatMap(r => r.prices) ?? [])].map(c => `${c.type} ${c.seats}`))
  const stray = terms.routes.flatMap(r => r.prices).find(p => !known.has(`${p.type} ${p.seats}`))
  if (stray) throw fail(422, `You have no ${typeOf(s.types, stray.type).one} with ${stray.seats} seats priced by distance or on a meter.`)
  return terms
}

export async function saveTerms(org: Org, input: TermsInput & { seenAt: string | null, reason?: string }, userId: string) {
  const next = await built(org, input)
  const { types } = await fleetSettings(org)
  const own = org.isHost
  const db = getAdminDB()
  // The row first, so two first saves side by side meet on its lock
  await db.insert(rideTerms).values({ organizationId: org.id }).onConflictDoNothing()
  const out = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(rideTerms).where(eq(rideTerms.organizationId, org.id)).for('update').limit(1)
    const fresh = !row!.terms && !row!.asked && !row!.askedNote
    if (!(fresh && input.seenAt === null) && row!.updatedAt.toISOString() !== (input.seenAt && new Date(input.seenAt).toISOString())) throw fail(409, 'This changed since you opened it. Reload the page, then make your change again.')
    const now = new Date()
    if (sameRideTerms(row!.terms, next)) {
      if (!row!.asked) return { waits: false, kind: null, seenAt: row!.updatedAt }
      // Back to what stands: nothing to ask any more
      await tx.update(rideTerms).set({ asked: null, askedAt: null, updatedAt: now }).where(eq(rideTerms.organizationId, org.id))
      return { waits: false, kind: 'back' as const, seenAt: now }
    }
    if (own) {
      if (row!.terms) {
        await requireTwoStep(userId, 'change what a trip costs', tx)
        if ((input.reason?.length ?? 0) < 3) throw fail(400, 'Say why it changes, in a few words (up to 300 characters).', { changes: rideTermsChanges(row!.terms, next, k => typeOf(types, k).name) })
      }
      await tx.insert(settingChange).values({ key: historyKey(org.id), before: row!.terms, after: next, reason: input.reason?.trim() || 'First prices', changedBy: userId })
      await tx.update(rideTerms).set({ terms: next, clearedAt: now, clearedBy: userId, asked: null, askedAt: null, askedNote: null, updatedAt: now }).where(eq(rideTerms.organizationId, org.id))
      return { waits: false, kind: 'changed' as const, seenAt: now }
    }
    // The same ask sent twice is one ask: who asked first keeps their place
    if (sameRideTerms(row!.asked, next)) return { waits: true, kind: null, seenAt: row!.updatedAt }
    await tx.update(rideTerms).set({ asked: next, askedAt: now, askedNote: null, updatedAt: now }).where(eq(rideTerms.organizationId, org.id))
    return { waits: true, kind: 'asked' as const, seenAt: now }
  })
  if (out.kind) await trace({ action: out.kind === 'asked' ? 'ride.terms_asked' : 'ride.terms_changed', userId, subject: { type: 'organization', id: org.id }, words: { reason: out.kind === 'changed' ? input.reason ?? null : null } })
  if (out.kind === 'asked' && allowRequest(`ride-terms-told:${org.id}`, 1, 3_600_000)) {
    await emailAboutOrg(attentionRecipients(), `${org.name}: what its trips cost`, [`${org.name} has sent what its trips cost for you to look at.`, '', 'Open System, Cars for hire:', '{base}/admin/82brands/system/fleet'], { orgId: org.id, action: 'ride.platform_told' })
  }
  return { waits: out.waits, seenAt: out.seenAt.toISOString() }
}

/** What waits for 82Brands, the longest first, each change in words */
export async function termsWaiting() {
  const rows = await getAdminDB().select({ row: rideTerms, org: organization }).from(rideTerms).innerJoin(organization, eq(organization.id, rideTerms.organizationId)).where(isNotNull(rideTerms.asked)).orderBy(asc(rideTerms.askedAt)).limit(50)
  return await Promise.all(rows.map(async ({ row, org }) => {
    const { types } = await fleetSettings(org)
    return { orgId: org.id, name: org.name, since: row.askedAt!.toISOString(), seenAt: row.updatedAt.toISOString(), first: !row.terms, changes: rideTermsChanges(row.terms, row.asked!, k => typeOf(types, k).name) }
  }))
}

/** 82Brands' yes or no to what was read (`seenAt`): a yes is what guests pay by from now on, kept with why */
export async function answerTerms(a: { orgId: string, seenAt: string, yes: boolean, words?: string }, userId: string) {
  const said = a.words?.trim() ?? ''
  const org = await getAdminDB().transaction(async (tx) => {
    const [row] = await tx.select().from(rideTerms).where(and(eq(rideTerms.organizationId, a.orgId), isNotNull(rideTerms.asked))).for('update').limit(1)
    if (!row) throw fail(409, 'This isn\'t waiting any more. Reload the page.')
    if (row.updatedAt.toISOString() !== new Date(a.seenAt).toISOString()) throw fail(409, 'This changed since you opened the page. Reload it and read it again.')
    if (said.length < 3 && (!a.yes || row.terms)) throw fail(400, a.yes ? 'Say why what guests pay changes, in a few words (up to 300 characters).' : 'Say why, in words its owner will read')
    const now = new Date()
    if (a.yes) {
      await tx.insert(settingChange).values({ key: historyKey(a.orgId), before: row.terms, after: row.asked, reason: said || 'First yes', changedBy: userId })
      await tx.update(rideTerms).set({ terms: row.asked, clearedAt: now, clearedBy: userId, asked: null, askedAt: null, askedNote: null, updatedAt: now }).where(eq(rideTerms.organizationId, a.orgId))
    }
    else await tx.update(rideTerms).set({ asked: null, askedAt: null, askedNote: said.slice(0, 300), updatedAt: now }).where(eq(rideTerms.organizationId, a.orgId))
    const [o] = await tx.select({ slug: organization.slug }).from(organization).where(eq(organization.id, a.orgId)).limit(1)
    return o!
  })
  await trace({ action: a.yes ? 'ride.terms_accepted' : 'ride.terms_declined', userId, subject: { type: 'organization', id: a.orgId }, words: { reason: said || null } })
  await emailAboutOrg(await ownersAndAdmins(a.orgId), a.yes ? 'We\'ve said yes to what your trips cost' : 'We can\'t take that change', a.yes
    ? ['We\'ve said yes to what your trips cost. Guests are priced by it from now on.', '', 'What a trip costs:', `{base}/admin/${org.slug}/cars/trips`]
    : ['We haven\'t taken the change you asked for, so trips cost what they did before.', '', 'Our note:', said, '', 'What a trip costs:', `{base}/admin/${org.slug}/cars/trips`], { orgId: a.orgId, action: 'ride.owner_told' })
  return { ok: true }
}
