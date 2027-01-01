import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { atlasCategory, fieldArea, fieldPhoto, guidePage, guideWait, messageLog } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { privacyVersionNow } from '../../../booking/server/utils/privacyVersionNow'
import { loadGeoRecords } from '../../../catalogue/server/utils/geoRecords'
import { consentToken } from '../../../themes/server/utils/consentToken'
import type { GeoExperience } from '../../../catalogue/shared/utils/geo'
import { ownAnchor, ownLink } from '../../../catalogue/shared/utils/ownDay'
import { guideConsentSentence, guidePath, guideSteps, guideStepsDone, type GuideArea, type GuideAreaLink, type GuideCard, type GuidePhoto, type GuideStory } from '../../shared/utils/guide'
import { checkGuideWords, freeSlug, guideBlock, guideKindName, guideWhen, type GuideFacts, type GuideWords } from '../../shared/utils/guideFacts'
import { GUIDE_ASKS, topicsOf } from '../../shared/utils/guideHear'
import { GUIDE_RULES } from '../../shared/utils/guideRules'
import { guideEntries, guideGivesAway, type GuideAreaFacts } from './atlas'
import type { FieldTx } from './prospects'
import { platformOrg } from './scoutAccess'
import { foundBy } from './tips'

/**
 * The guide (#1128, D514 to D516): the atlas's public pages. What guests get
 * is made here, from `guideEntries()` (which has no contact, rate or pin to
 * give) and the words written for them. Whether a page is there is worked out
 * at each request, so a no from whoever may give one takes it off at once.
 * System → Atlas writes and publishes; every one of its routes asks first.
 */
type Page = typeof guidePage.$inferSelect
export const guideRefusal = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, data })
export const guideOn = async () => (await rulesNow(GUIDE_RULES)).guide === 'on'

export interface Shown { page: Page & { slug: string }, facts: GuideFacts, area: GuideAreaFacts }
/** Every page that is on the guide now, whether or not the guide is switched on. Of two pages of one experience, the one that was there first */
export async function guideShown(): Promise<{ orgId: string, shown: Shown[], areas: GuideAreaFacts[], entries: GuideFacts[] }> {
  const { orgId, entries, areas } = await guideEntries()
  const pages = await getAdminDB().select().from(guidePage).where(and(eq(guidePage.organizationId, orgId), isNotNull(guidePage.publishedAt))).orderBy(guidePage.publishedAt, guidePage.id)
  const shown: Shown[] = []
  for (const facts of entries) {
    const page = pages.find(p => facts.ids.includes(p.entryId))
    const area = areas.find(a => a.id === facts.areaId)
    if (page?.slug && area && !guideBlock(facts)) shown.push({ page: { ...page, slug: page.slug }, facts, area })
  }
  // What can be booked first, then the furthest along, then the newest
  return { orgId, areas, entries, shown: shown.sort((a, b) => guideStepsDone(b.facts.stage) - guideStepsDone(a.facts.stage) || b.page.publishedAt!.getTime() - a.page.publishedAt!.getTime()) }
}
/** On sale, and the site is taking bookings (D2): a guest can book it today */
export const guideBookable = (s: Pick<Shown, 'facts'>) => s.facts.stage === 'bookable' && !!useRuntimeConfig().public.bookingOpen
const bookable = guideBookable
/** Until then the last step isn't done */
const steps = (s: Shown) => Math.min(guideStepsDone(s.facts.stage), bookable(s) ? 4 : 3)
const kindNames = async () => new Map((await getAdminDB().select({ key: atlasCategory.key, name: atlasCategory.name }).from(atlasCategory).orderBy(atlasCategory.position)).map(c => [c.key, guideKindName(c.key, c.name)]))
/** What is on sale as the public site has it: where a price, a cover and a public place come from, and nowhere else */
async function publicSite() {
  const { experiences, themes } = await loadGeoRecords()
  const anchor = ownAnchor('day', themes)
  return { sale: new Map(experiences.map(e => [e.slug, e])), /** A day of their own, for a place to join */ plan: anchor && ownLink(anchor, 'day') }
}

/** Widths ours are sent at: a card, and a page on a sharp phone */
export const GUIDE_PHOTO_WIDTHS = [480, 960] as const
const ownPhoto = (s: Shown) => s.page.photoId && s.facts.photosAllowed ? { src: `/api/guide/photos/${s.page.slug}`, alt: s.page.photoAlt ?? '', own: true as const } : null
const photoOf = (s: Shown, sale: GeoExperience | undefined): GuidePhoto | null => (bookable(s) && sale?.photos[0]) || ownPhoto(s)

/** The sentence beside its tick is signed with the notice it was shown with (D174), so one kept on a phone still counts */
const card = (s: Shown, kinds: Map<string, string>, sale: Map<string, GeoExperience>, privacy: string): GuideCard => ({
  slug: s.page.slug, title: s.page.title, lead: s.page.lead, kind: s.facts.kind, kindName: kinds.get(s.facts.kind) ?? s.facts.kind, town: s.facts.town?.name ?? null,
  bookable: bookable(s), book: bookable(s) ? s.facts.product?.slug ?? null : null, steps: steps(s), howLong: s.page.howLong, photo: photoOf(s, s.facts.product ? sale.get(s.facts.product.slug) : undefined),
  topics: topicsOf(s.page), token: bookable(s) ? null : consentToken(guidePath(s.page.slug), guideConsentSentence(s.page.title), privacy)
})
const areaLinks = (shown: Shown[], areas: GuideAreaFacts[]): GuideAreaLink[] => areas.filter((a): a is GuideAreaFacts & { slug: string } => !!a.slug)
  .map((a) => { const here = shown.filter(s => s.area.id === a.id); return { slug: a.slug, name: a.name, places: here.length, bookable: here.filter(bookable).length } })
  .sort((a, b) => b.bookable - a.bookable || b.places - a.places || a.name.localeCompare(b.name))

/** One area's guide; with no address, the one with most to book. Null when there is no such area, or the guide is off */
export async function guideArea(slug?: string): Promise<GuideArea | null> {
  if (!await guideOn()) return null
  const [{ shown, areas }, kinds, { sale, plan }, privacy] = await Promise.all([guideShown(), kindNames(), publicSite(), privacyVersionNow()])
  const links = areaLinks(shown, areas)
  const at = slug ?? links[0]?.slug
  // Nothing published anywhere yet: the first open area, as one only just started
  const area = at ? areas.find(a => a.slug === at) : areas[0]
  if (!area) return null
  const here = shown.filter(s => s.area.id === area.id)
  const places = here.map(s => card(s, kinds, sale, privacy))
  const towns = new Map<string, GuideArea['map']['towns'][number]>()
  for (const s of here.filter(s => !bookable(s) && s.facts.town)) {
    const t = s.facts.town!
    towns.set(t.name, { ...t, places: [...towns.get(t.name)?.places ?? [], s.page.slug] })
  }
  return {
    slug: area.slug ?? '', name: area.name, near: area.near, places, plan, asks: GUIDE_ASKS, readAt: new Date().toISOString(),
    kinds: [...kinds].map(([key, name]) => ({ key, name, places: places.filter(p => p.kind === key).length })).filter(k => k.places),
    others: links.filter(l => l.slug !== area.slug && l.places > 0),
    map: {
      towns: [...towns.values()],
      pins: here.filter(bookable).flatMap((s) => { const e = s.facts.product && sale.get(s.facts.product.slug); return e && e.lat != null && e.lng != null ? [{ slug: s.page.slug, lat: e.lat, lng: e.lng }] : [] })
    }
  }
}

/** One place's page; null when it isn't on the guide */
export async function guideStory(slug: string): Promise<GuideStory | null> {
  if (!await guideOn()) return null
  const [{ orgId, shown }, kinds, { sale, plan }, privacy] = await Promise.all([guideShown(), kindNames(), publicSite(), privacyVersionNow()])
  const s = shown.find(x => x.page.slug === slug)
  if (!s?.area.slug) return null
  const product = bookable(s) ? s.facts.product : null
  const e = product ? sale.get(product.slug) : undefined
  const near = shown.filter(x => x !== s && x.area.id === s.area.id)
  return {
    ...card(s, kinds, sale, privacy), plan, readAt: new Date().toISOString(), story: s.page.story, when: guideWhen(s.facts.months, s.facts.days), stepsWords: guideSteps(steps(s), s.facts.triedOn),
    foundBy: await foundBy(orgId, s.facts.ids), area: { slug: s.area.slug, name: s.area.name },
    spot: !!product && !!e && (!!e.meetingPoint || e.lat != null),
    price: product ? { guestPricePesewas: e?.guestPricePesewas ?? null, priceFrom: !!e?.priceFrom, priceBasis: e?.priceBasis ?? 'per_person' } : null,
    // The same town first, then the order of the list
    near: [...near.filter(x => x.facts.town?.name === s.facts.town?.name), ...near.filter(x => x.facts.town?.name !== s.facts.town?.name)].slice(0, 3).map(x => card(x, kinds, sale, privacy))
  }
}

/** The photo a page shows, while it may be shown: one of its scouts' own, chosen by a person */
export async function guidePhoto(slug: string) {
  if (!await guideOn()) return null
  const { orgId, shown } = await guideShown()
  const s = shown.find(x => x.page.slug === slug)
  if (!s || !ownPhoto(s)) return null
  const [p] = await photosOf(orgId, s.facts.prospectIds, s.page.photoId!)
  return p ? { organizationId: orgId, prospectId: p.prospectId, id: p.id } : null
}
/** Never a paper or their gate (D455, D484) */
const photosOf = async (orgId: string, prospectIds: string[], id?: string) => prospectIds.length
  ? await getAdminDB().select({ id: fieldPhoto.id, prospectId: fieldPhoto.prospectId }).from(fieldPhoto)
      .where(and(eq(fieldPhoto.organizationId, orgId), inArray(fieldPhoto.prospectId, prospectIds), eq(fieldPhoto.kind, 'photo'), eq(fieldPhoto.isGate, false), id ? eq(fieldPhoto.id, id) : undefined)).orderBy(fieldPhoto.createdAt)
  : []

/** What the sitemap, llms.txt and the public API may name; empty while the guide is off. Only areas with a place in them */
export async function guideLinks() {
  if (!await guideOn()) return { areas: [], places: [] }
  const [{ shown, areas }, kinds, { sale }, privacy] = await Promise.all([guideShown(), kindNames(), publicSite(), privacyVersionNow()])
  const day = (d: Date) => d.toISOString()
  const places = shown.filter(s => s.area.slug).map(s => ({ ...card(s, kinds, sale, privacy), area: s.area.name, areaSlug: s.area.slug!, updatedAt: day(s.page.updatedAt) }))
  return { areas: areaLinks(shown, areas).filter(a => a.places).map(a => ({ ...a, updatedAt: places.filter(p => p.areaSlug === a.slug).map(p => p.updatedAt).sort().at(-1)! })), places }
}

/* ---- who is waiting (D516) ---- */

/** How many people asked to be told of each page in the days to `day`, those since forgotten counted too; `wantedBy` is how many make one wanted */
async function askedOf(orgId: string, until = new Date()) {
  const { wantedBy, wantedDays } = await rulesNow(GUIDE_RULES)
  const rows = await getAdminDB().select({ pageId: guideWait.pageId, entryId: guidePage.entryId, asked: sql<number>`(count(*) filter (where ${guideWait.consentAt} > ${until.toISOString()}::timestamptz - make_interval(days => ${wantedDays})))::int`, /** Who hasn't had their message yet */ waiting: sql<number>`(count(*) filter (where ${guideWait.forgottenAt} is null and not exists (select 1 from ${messageLog} m where m.kind = 'guide_open' and m.subject = ${guideWait.id} || ':' || (${guideWait.consentAt} at time zone 'UTC')::date)))::int` })
    .from(guideWait).innerJoin(guidePage, eq(guidePage.id, guideWait.pageId)).where(eq(guideWait.organizationId, orgId)).groupBy(guideWait.pageId, guidePage.entryId)
  return { rows, wantedBy, wantedDays }
}
export interface GuideAsked { /** People who asked in the days that count */ asked: number, /** Enough, and it can't be booked yet: first on the list */ wanted: boolean }
async function askedOnEither(pageIds: string[], days: number) {
  const [r] = await getAdminDB().select({ n: sql<number>`count(distinct coalesce(${guideWait.phone}, ${guideWait.email}, ${guideWait.id}::text))::int` }).from(guideWait)
    .where(and(inArray(guideWait.pageId, pageIds), sql`${guideWait.consentAt} > now() - make_interval(days => ${days})`))
  return r?.n ?? 0
}
/** By entry and by scout's prospect, for the two lists staff read. Once it can be booked nobody waits, so it is on neither */
export async function guideAsked(): Promise<{ entries: Record<string, GuideAsked>, prospects: Record<string, GuideAsked>, /** Wanted, and no scout's yet: by the words guests read, and never the entry's own */ nobodys: Array<{ areaId: string, title: string, path: string, asked: number }>, days: number }> {
  const { orgId, entries, shown } = await guideShown()
  const { rows, wantedBy, wantedDays } = await askedOf(orgId)
  const out = { entries: {} as Record<string, GuideAsked>, prospects: {} as Record<string, GuideAsked>, nobodys: [] as Array<{ areaId: string, title: string, path: string, asked: number }>, days: wantedDays }
  if (!rows.length) return out
  for (const e of entries.filter(e => e.stage !== 'bookable')) {
    const theirs = rows.filter(r => e.ids.includes(r.entryId))
    // Two pages of one place, since their reports were put together: somebody on both is one person
    const asked = theirs.length > 1 ? await askedOnEither(theirs.map(r => r.pageId), wantedDays) : theirs[0]?.asked ?? 0
    if (!asked) continue
    const a = { asked, wanted: asked >= wantedBy && !e.off }
    out.entries[e.id] = a
    for (const p of e.prospectIds) out.prospects[p] = a
    const page = shown.find(s => s.facts === e)
    if (a.wanted && !e.prospectIds.length && page) out.nobodys.push({ areaId: page.area.id, title: page.page.title, path: guidePath(page.page.slug), asked })
  }
  // A scout opens its page: not while there is none
  out.nobodys = await guideOn() ? out.nobodys.sort((a, b) => b.asked - a.asked) : []
  return out
}
/** The measure `guide_interest`: people who asked in the days that count, in all and for each page. Nobody's number is in it */
export async function guideInterestParts(): Promise<Array<{ part: string, unit: 'count', value: number | null, why?: 'switched_off' }>> {
  if (!await guideOn()) return [{ part: '', unit: 'count', value: null, why: 'switched_off' }]
  const { rows } = await askedOf((await platformOrg()).id)
  return [{ part: '', unit: 'count', value: rows.reduce((n, r) => n + r.asked, 0) }, ...rows.filter(r => r.asked).map(r => ({ part: `page:${r.pageId}`, unit: 'count' as const, value: r.asked }))]
}

/* ---- System → Atlas, one entry ---- */

const one = async (entryId: string) => {
  const { orgId, entries, areas } = await guideEntries()
  const facts = entries.find(e => e.ids.includes(entryId))
  if (!facts) throw guideRefusal(404, 'No such entry')
  const pages = await getAdminDB().select().from(guidePage).where(inArray(guidePage.entryId, facts.ids)).orderBy(sql`${guidePage.publishedAt} nulls last`, guidePage.id)
  return { orgId, facts, areas, page: pages[0] ?? null }
}
const seal = (p: Page) => p.updatedAt.toISOString()
export async function guideOffice(entryId: string) {
  const { orgId, facts, page } = await one(entryId)
  const [on, { rows, wantedDays }, photos] = await Promise.all([guideOn(), askedOf(orgId), photosOf(orgId, facts.prospectIds)])
  const asked = page && rows.find(r => r.pageId === page.id)
  return {
    on, block: guideBlock(facts), photosAllowed: facts.photosAllowed, photos: photos.map(p => p.id), bookable: facts.stage === 'bookable', town: facts.town?.name ?? null,
    /** Its words name who to ask for, or their number: a contact added since they were written */
    givesAway: !!page && await guideGivesAway(entryId, [page.title, page.lead, page.story, page.howLong, page.photoAlt].filter(Boolean).join('\n')),
    when: guideWhen(facts.months, facts.days), asked: asked?.asked ?? 0, waiting: asked?.waiting ?? 0, days: wantedDays,
    page: page && { title: page.title, lead: page.lead, story: page.story, howLong: page.howLong, photoId: page.photoId, photoAlt: page.photoAlt, path: page.slug ? guidePath(page.slug) : null, publishedOn: page.publishedAt?.toISOString().slice(0, 10) ?? null, seal: seal(page) }
  }
}
export type GuideOffice = Awaited<ReturnType<typeof guideOffice>>

/** Whoever holds this lock is the only one writing the guide, so two addresses are never made the same */
const lockGuide = (tx: FieldTx, orgId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`guide:${orgId}`}))`)
const isLive = async (entryId: string) => !!(await one(entryId)).page?.publishedAt
export { isLive as guideIsLive }

/** Keeps the words. On a page guests can read they show at once, so the route asks for what publishing asks (`live`); one published meanwhile is refused */
export async function saveGuideWords(by: string, entryId: string, given: GuideWords, o: { live: boolean, seal: string | null }) {
  const checked = checkGuideWords(given)
  if ('problem' in checked) throw guideRefusal(422, checked.problem)
  const w = checked.words
  if (await guideGivesAway(entryId, [w.title, w.lead, w.story, w.howLong, w.photoAlt].filter(Boolean).join('\n'))) throw guideRefusal(422, 'These words name who to ask for, or give their number. Take that out: nobody may reach them without us.')
  const { orgId, facts, page } = await one(entryId)
  if (w.photoId) {
    if (!facts.photosAllowed) throw guideRefusal(422, 'We may not use its photos yet. Put the answer under Photos we have.')
    if (!(await photosOf(orgId, facts.prospectIds, w.photoId)).length) throw guideRefusal(422, 'Choose one of its photos.')
  }
  return await getAdminDB().transaction(async (tx) => {
    await lockGuide(tx, orgId)
    const [was] = page ? await tx.select().from(guidePage).where(eq(guidePage.id, page.id)).for('update').limit(1) : await tx.select().from(guidePage).where(inArray(guidePage.entryId, facts.ids)).limit(1)
    if (was ? seal(was) !== o.seal : o.seal !== null) throw guideRefusal(409, 'Somebody changed these words since you opened them. Reload the page.')
    if (was?.publishedAt && !o.live) throw guideRefusal(409, 'It is on the guide now, so changing it shows guests at once. Reload the page.')
    const [row] = was
      ? await tx.update(guidePage).set(w).where(eq(guidePage.id, was.id)).returning()
      : await tx.insert(guidePage).values({ ...w, organizationId: orgId, entryId: facts.id }).returning()
    await trace({ action: 'guide.words_saved', level: 'platform', userId: by, subject: { type: 'guide_page', id: row!.id }, facts: { live: !!row!.publishedAt } }, tx)
    return { seal: seal(row!) }
  })
}

/** Puts it on the guide, with the words as they were read (`seal`): refused for anything `guideBlock()` refuses. Its address, and its area's, are made once */
export async function publishGuide(by: string, entryId: string, read: string) {
  const { orgId, facts, areas, page } = await one(entryId)
  if (!page) throw guideRefusal(422, 'Write its words for guests first.')
  const block = guideBlock(facts)
  if (block) throw guideRefusal(422, block)
  const area = areas.find(a => a.id === facts.areaId)!
  // The contact may have been added after the words were written
  if (await guideGivesAway(entryId, [page.title, page.lead, page.story, page.howLong, page.photoAlt].filter(Boolean).join('\n'))) throw guideRefusal(422, 'Its words name who to ask for, or give their number. Take that out first.')
  return await getAdminDB().transaction(async (tx) => {
    await lockGuide(tx, orgId)
    const [was] = await tx.select().from(guidePage).where(eq(guidePage.id, page.id)).for('update').limit(1)
    if (!was || seal(was) !== read) throw guideRefusal(409, 'Somebody changed these words since you read them. Reload the page and read them again.')
    if (was.publishedAt) throw guideRefusal(409, 'It is on the guide already.')
    const slug = was.slug ?? freeSlug(was.title, (await tx.select({ slug: guidePage.slug }).from(guidePage).where(isNotNull(guidePage.slug))).map(p => p.slug!))
    if (!area.slug) {
      const taken = (await tx.select({ slug: fieldArea.guideSlug }).from(fieldArea).where(isNotNull(fieldArea.guideSlug))).map(a => a.slug!)
      await tx.update(fieldArea).set({ guideSlug: freeSlug(area.name, taken, 'area') }).where(and(eq(fieldArea.id, area.id), sql`${fieldArea.guideSlug} is null`))
    }
    await tx.update(guidePage).set({ slug, publishedAt: new Date(), publishedBy: by }).where(eq(guidePage.id, was.id))
    await trace({ action: 'guide.published', level: 'platform', userId: by, subject: { type: 'guide_page', id: was.id } }, tx)
    return { path: guidePath(slug) }
  })
}
/** Takes it off at once. Its words, its address and who is waiting are kept */
export async function unpublishGuide(by: string, entryId: string) {
  const { orgId, page } = await one(entryId)
  return await getAdminDB().transaction(async (tx) => {
    await lockGuide(tx, orgId)
    const [off] = page ? await tx.update(guidePage).set({ publishedAt: null, publishedBy: null, openedAt: null }).where(and(eq(guidePage.id, page.id), isNotNull(guidePage.publishedAt))).returning({ id: guidePage.id }) : []
    if (!off) throw guideRefusal(409, 'It isn\'t on the guide.')
    await trace({ action: 'guide.taken_off', level: 'platform', userId: by, subject: { type: 'guide_page', id: off.id } }, tx)
    return { ok: true }
  })
}

/* ---- a person's own (R35), for System → Guests and data ---- */

/** What we hold of somebody who asked to be told, by their number or email */
export async function guideWaitsOf(key: { phone: string } | { email: string }, most: number) {
  return await getAdminDB().select({ id: guideWait.id, title: guidePage.title, phone: guideWait.phone, email: guideWait.email, consentAt: guideWait.consentAt, consentWording: guideWait.consentWording, consentVersion: guideWait.consentVersion, createdAt: guideWait.createdAt })
    .from(guideWait).innerJoin(guidePage, eq(guidePage.id, guideWait.pageId)).where('phone' in key ? eq(guideWait.phone, key.phone) : eq(guideWait.email, key.email.toLowerCase())).orderBy(desc(guideWait.createdAt)).limit(most)
}
/** Their number or email goes; that somebody asked, and when, stays as a count */
export async function forgetGuideWaits(tx: FieldTx, ids: string[], at: Date) {
  if (ids.length) await tx.update(guideWait).set({ phone: null, email: null, forgottenAt: at }).where(inArray(guideWait.id, ids))
}
