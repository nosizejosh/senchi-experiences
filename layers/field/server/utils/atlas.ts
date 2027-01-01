import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import { atlasApart, atlasCategory, atlasEntry, fieldArea, fieldPack, fieldPhoto, fieldProspect, fieldVerify, fieldVisit, product, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { fieldsChanged } from '../../../activity/shared/utils/activity'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { ATLAS_TEXT, atlasCoverage, atlasFacts, atlasNext, atlasOff, atlasStage, checkAtlas, countsAs, coverageParts, groupAtlas, nameKey, sameExperience, type AtlasCategory, type AtlasChange, type AtlasConsent, type AtlasFacts, type AtlasGroup, type AtlasPhotoRights, type AtlasRow, type AtlasSource, type AtlasStage, type AtlasTried } from '../../shared/utils/atlas'
import { ATLAS_RULES } from '../../shared/utils/atlasRules'
import type { ProspectStatus, ScoutArea } from '../../shared/utils/scouts'
import { namesSomebody, townNear, townOfArea, type GuideFacts } from '../../shared/utils/guideFacts'
import { TOWNS } from '../../../catalogue/app/lib/ghanaTowns'
import { SCOUT_RULES } from '../../shared/utils/scoutRules'
import { sameAnswer } from '../../shared/utils/packs'
import { packView, type FieldTx } from './prospects'
import { platformOrg } from './scoutAccess'

/**
 * The atlas (#1109, D453 to D455): every experience 82Brands knows of. Every
 * route asks requireSysAdmin() first; each query here names the organisation.
 * A contact leaves this file by `openContact()` and `atlasExport()` alone, and
 * both write down who looked before they answer. Names, numbers and notes are
 * never in an event or a log.
 *
 * One lock, `atlas:<organisation>`, holds merging, and is taken after a
 * prospect's row or phone number and before any entry's row.
 */
type Db = Pick<FieldTx, 'select'>
export const atlasRefusal = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, data })
const lockAtlas = (tx: FieldTx, orgId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`atlas:${orgId}`}))`)
const NOBODY = '00000000-0000-0000-0000-000000000000'
const today = () => new Date().toISOString().slice(0, 10)

export async function atlasCategories(db: Db = getAdminDB()): Promise<AtlasCategory[]> {
  return (await db.select().from(atlasCategory).orderBy(asc(atlasCategory.position), asc(atlasCategory.key))).map(c => ({ key: c.key, name: c.name, retired: !!c.retiredAt }))
}

async function areasIn(orgId: string, db: Db): Promise<ScoutArea[]> {
  return (await db.select().from(fieldArea).where(eq(fieldArea.organizationId, orgId)).orderBy(asc(fieldArea.name))).map(a => ({ id: a.id, name: a.name, lat: a.lat, lng: a.lng, radiusMetres: a.radiusMetres, open: !a.closedAt }))
}

/** Every entry with the prospect it is and what guests can book of it */
async function readRows(orgId: string, db: Db): Promise<AtlasRow[]> {
  const rows = await db.select({
    e: atlasEntry, p: fieldProspect, k: fieldPack, scout: user.name,
    visitedOn: sql<string | null>`(select max(v.visited_at)::date::text from ${fieldVisit} v where v.prospect_id = ${fieldProspect.id})`,
    product: { id: product.id, slug: product.slug, name: product.name, status: product.status, inStay: product.inStay, testedOn: product.testedOn, lat: product.lat, lng: product.lng }
  }).from(atlasEntry)
    .leftJoin(fieldProspect, eq(fieldProspect.id, atlasEntry.prospectId)).leftJoin(fieldPack, eq(fieldPack.prospectId, fieldProspect.id)).leftJoin(user, eq(user.id, fieldProspect.scoutId)).leftJoin(product, eq(product.id, atlasEntry.productId))
    .where(eq(atlasEntry.organizationId, orgId)).orderBy(asc(atlasEntry.createdAt), asc(atlasEntry.id))
  const shots = await db.select({ id: fieldPhoto.prospectId, kind: fieldPhoto.kind, n: sql<number>`count(*)::int` }).from(fieldPhoto).where(and(eq(fieldPhoto.organizationId, orgId), eq(fieldPhoto.isGate, false))).groupBy(fieldPhoto.prospectId, fieldPhoto.kind)
  const of = new Map(shots.map(s => [`${s.id} ${s.kind}`, s.n]))
  // What our call and our test said (#1106): the newest first
  const checks = Map.groupBy(await db.select({ prospectId: fieldVerify.prospectId, stage: fieldVerify.stage, calledAt: fieldVerify.calledAt, testedOn: fieldVerify.testedOn, failedAt: fieldVerify.failedAt, note: fieldVerify.testNote }).from(fieldVerify).where(eq(fieldVerify.organizationId, orgId)).orderBy(desc(fieldVerify.sentAt), desc(fieldVerify.createdAt)), c => c.prospectId)
  const checkedOf = (id: string) => {
    const [last, test] = [checks.get(id)?.[0], checks.get(id)?.find(c => c.testedOn)]
    return {
      checkedOn: last && (last.stage === 'test' || last.stage === 'passed') ? last.calledAt!.toISOString().slice(0, 10) : null,
      tried: test ? { on: test.testedOn!, result: (test.failedAt === 'test' ? 'again' : 'good') as AtlasTried, note: test.note } : null
    }
  }
  return rows.map(({ e, p, k, scout, visitedOn, product: g }) => ({
    ...e, source: e.source as AtlasSource, consent: e.consent as AtlasConsent, photoRights: e.photoRights as AtlasPhotoRights, triedResult: e.triedResult as AtlasTried | null, mergedHow: e.mergedHow as AtlasRow['mergedHow'], createdAt: e.createdAt.toISOString(),
    prospect: p && {
      id: p.id, name: p.name, category: p.category, areaId: p.areaId, lat: p.lat, lng: p.lng, contactName: p.contactName, contactPhone: p.contactPhone, status: p.status as ProspectStatus, ...checkedOf(p.id), visitedOn, pack: k && packView(k), scout,
      photos: of.get(`${p.id} photo`) ?? 0, licences: of.get(`${p.id} licence`) ?? 0, insurances: of.get(`${p.id} insurance`) ?? 0
    },
    // On sale as the public site has it (docs/code/22)
    product: g && g.id ? { id: g.id, slug: g.slug, name: g.name, live: g.status === 'published' && g.inStay !== 'only', testedOn: g.testedOn, lat: g.lat, lng: g.lng } : null
  }))
}

interface Known { group: AtlasGroup, id: string, facts: AtlasFacts, stage: AtlasStage, off: boolean }
/** Every experience, its reports taken together */
async function readAtlas(orgId: string, edgeMetres: number, db: Db): Promise<{ known: Known[], areas: ScoutArea[] }> {
  const areas = await areasIn(orgId, db)
  const known = groupAtlas(await readRows(orgId, db)).map((group): Known => {
    const facts = atlasFacts(group, areas, edgeMetres)
    return { group, id: group[0].id, facts, stage: atlasStage(facts), off: atlasOff(facts) }
  })
  return { known, areas }
}
const pairKey = (a: string, b: string) => a < b ? `${a} ${b}` : `${b} ${a}`
/** Pairs somebody said are two things: said of any of their reports, it holds for both */
async function apartIn(orgId: string, db: Db) {
  const said = new Set((await db.select({ a: atlasApart.a, b: atlasApart.b }).from(atlasApart).where(eq(atlasApart.organizationId, orgId))).map(x => pairKey(x.a, x.b)))
  return (x: Known, y: Known) => said.size > 0 && x.group.some(a => y.group.some(b => said.has(pairKey(a.id, b.id))))
}

/**
 * Merges an entry into the one it surely is (`sameExperience()`), the oldest
 * first. Read the settings before the transaction, as prospects do.
 */
async function settle(tx: FieldTx, orgId: string, id: string, by: string | null, rules: { near: Parameters<typeof sameExperience>[2], edgeMetres: number, /** By its scout: what was merged by itself is looked at again */ corrected?: boolean }): Promise<string> {
  await lockAtlas(tx, orgId)
  const { known } = await readAtlas(orgId, rules.edgeMetres, tx)
  const mine = known.find(k => k.group.some(r => r.id === id))
  if (!mine) return id
  if (rules.corrected && await noLongerOne(tx, mine.group, id, by, rules)) return await settle(tx, orgId, id, by, { ...rules, corrected: false })
  const apart = await apartIn(orgId, tx)
  for (const other of known) {
    if (other === mine || apart(mine, other)) continue
    const same = sameExperience(mine.facts, other.facts, rules.near)
    // One is on sale and nobody may sell the other: for a person to settle
    if (!same?.sure || (mine.facts.product && other.facts.notForSale) || (other.facts.product && mine.facts.notForSale)) continue
    const [into, from] = other.group[0].createdAt <= mine.group[0].createdAt ? [other, mine] : [mine, other]
    await tx.update(atlasEntry).set({ mergedInto: into.id, mergedHow: same.by }).where(eq(atlasEntry.id, from.id))
    await trace({ action: 'atlas.merged', level: 'platform', userId: by, subject: { type: 'atlas_entry', id: from.id }, facts: { into: into.id, how: same.by } }, tx)
    return into.id
  }
  return mine.id
}

/** A scout put right what an entry was merged by: a merge nobody chose is undone when the two halves are no longer surely one, and is then asked about or merged elsewhere */
async function noLongerOne(tx: FieldTx, group: AtlasGroup, id: string, by: string | null, rules: { near: Parameters<typeof sameExperience>[2] }): Promise<boolean> {
  let undone = false
  for (const edge of group.filter(r => r.mergedInto && r.mergedHow !== 'person' && (r.id === id || r.mergedInto === id))) {
    // The entry with what was merged into it, and the rest
    const half = groupAtlas(group.map(r => r === edge ? { ...r, mergedInto: null } : r))
    const [a, b] = [half.find(g => g[0].id === edge.id)!, half.find(g => g[0].id !== edge.id)!]
    if (sameExperience(atlasFacts(a), atlasFacts(b), rules.near)?.sure) continue
    await tx.update(atlasEntry).set({ mergedInto: null, mergedHow: null }).where(eq(atlasEntry.id, edge.id))
    await trace({ action: 'atlas.separated', level: 'platform', userId: by, subject: { type: 'atlas_entry', id: edge.id }, facts: { into: edge.mergedInto, how: edge.mergedHow } }, tx)
    undone = true
  }
  return undone
}
export async function atlasSettings() {
  const [near, scouts] = await Promise.all([rulesNow(ATLAS_RULES), rulesNow(SCOUT_RULES)])
  return { near, edgeMetres: scouts.edgeMetres }
}
type Settings = Awaited<ReturnType<typeof atlasSettings>>

/** After a scout adds or changes a prospect: its entry is there already (a trigger); this merges it where it belongs. Inside the scout's own transaction */
export async function settleProspect(tx: FieldTx, orgId: string, prospectId: string, by: string, settings: Settings, corrected = false) {
  const [e] = await tx.select({ id: atlasEntry.id }).from(atlasEntry).where(eq(atlasEntry.prospectId, prospectId)).limit(1)
  if (e) await settle(tx, orgId, e.id, by, { ...settings, corrected })
}

/** The prospects that are one experience with this one, itself among them, however many scouts found it (D453) */
export async function sameBusiness(tx: Db, orgId: string, prospectId: string): Promise<string[]> {
  const group = groupAtlas(await readRows(orgId, tx)).find(g => g.some(r => r.prospect?.id === prospectId))
  return [...new Set([prospectId, ...(group ?? []).flatMap(r => r.prospect ? [r.prospect.id] : [])])]
}
/** Why nothing may be sold of what this pack is about, or that it is a product already; null when it may be */
export async function notToSell(tx: Db, orgId: string, prospectId: string): Promise<{ why: string, productId: string | null } | null> {
  const group = groupAtlas(await readRows(orgId, tx)).find(g => g.some(r => r.prospect?.id === prospectId))
  if (!group) return null
  const f = atlasFacts(group)
  if (f.product) return { why: `The atlas has it as ${f.product.name} already. Choose that under "It is in Catalogue already".`, productId: f.product.id }
  if (f.notForSale) return { why: 'The atlas says none of it is for sale.', productId: null }
  return f.consent === 'no' ? { why: 'The atlas says whoever may say yes said no.', productId: null } : null
}

/** What the atlas says of the photos we have of what this pack is about, and what must not be photographed there (#1266) */
export async function photoRights(tx: Db, orgId: string, prospectId: string): Promise<Pick<AtlasFacts, 'photoRights' | 'notPhotographed'>> {
  const group = groupAtlas(await readRows(orgId, tx)).find(g => g.some(r => r.prospect?.id === prospectId))
  if (!group) return { photoRights: 'not_asked', notPhotographed: null }
  const { photoRights, notPhotographed } = atlasFacts(group)
  return { photoRights, notPhotographed }
}

/**
 * The product a scout's pack became (#1106): its entry is that product from
 * now on. Inside the caller's transaction, after the prospect's row. False
 * when the entry has one, nobody may sell it, or the product is another's.
 */
export async function tieProduct(tx: FieldTx, orgId: string, prospectId: string, productId: string, by: string): Promise<boolean> {
  await lockAtlas(tx, orgId)
  const group = groupAtlas(await readRows(orgId, tx)).find(g => g.some(r => r.prospect?.id === prospectId))
  if (!group || group.some(r => r.product || r.notForSale)) return false
  if ((await tx.select({ id: atlasEntry.id }).from(atlasEntry).where(eq(atlasEntry.productId, productId)).limit(1)).length) return false
  await tx.update(atlasEntry).set({ productId }).where(eq(atlasEntry.id, group[0].id))
  await trace({ action: 'atlas.changed', level: 'platform', userId: by, subject: { type: 'atlas_entry', id: group[0].id }, change: [{ field: 'productId', before: '-', after: '-' }] }, tx)
  return true
}

/* ---- System → Atlas ---- */

/** One line of the list: whether there is a contact, never what it is */
const line = (k: Known, areas: ScoutArea[]) => ({
  id: k.id, name: k.facts.name, category: k.facts.category, stage: k.stage, off: k.off, next: atlasNext(k.facts), areaId: k.facts.areaId, area: areas.find(a => a.id === k.facts.areaId)?.name ?? null, pin: k.facts.pin,
  source: k.group[0].source, reports: k.group.length, hasContact: !!(k.facts.contactPhone || k.facts.contactName), addedOn: k.group[0].createdAt.slice(0, 10)
})
export type AtlasLine = ReturnType<typeof line>

/** Pairs that might be one experience, the likeliest first. Those nobody may sell are still compared: a second scout may find one again */
function mightBeOne(known: Known[], near: Settings['near'], apart: (a: Known, b: Known) => boolean, only?: string) {
  const out: Array<{ a: Known, b: Known, by: 'phone' | 'name' }> = []
  for (let i = 0; i < known.length; i++) {
    for (let j = i + 1; j < known.length; j++) {
      const [a, b] = [known[i]!, known[j]!]
      if (only && a.id !== only && b.id !== only) continue
      const same = sameExperience(a.facts, b.facts, near)
      if (same && !apart(a, b)) out.push({ a, b, by: same.by })
    }
  }
  return out.sort((x, y) => Number(y.by === 'phone') - Number(x.by === 'phone'))
}
const PAIRS_SHOWN = 20
const UNLISTED_SHOWN = 50

export async function atlasOffice() {
  const org = await platformOrg()
  const db = getAdminDB()
  const settings = await atlasSettings()
  const [{ known, areas }, categories, limits, apart, unlisted] = await Promise.all([
    readAtlas(org.id, settings.edgeMetres, db), atlasCategories(db), coverLimits(), apartIn(org.id, db),
    // Things to do on sale that no entry is tied to: the grid can't count them until one is
    db.select({ id: product.id, name: product.name }).from(product).where(and(eq(product.status, 'published'), ne(product.inStay, 'only'), inArray(product.kind, ['experience', 'meal', 'day_pass']), sql`not exists (select 1 from ${atlasEntry} e where e.product_id = ${product.id})`)).orderBy(asc(product.name)).limit(UNLISTED_SHOWN)
  ])
  const pairs = mightBeOne(known, settings.near, apart)
  const used = new Set(known.map(k => k.facts.category))
  const shown = categories.filter(c => !c.retired || used.has(c.key))
  return {
    entries: known.map(k => line(k, areas)), categories, areas: areas.map(a => ({ id: a.id, name: a.name, open: a.open })), limits,
    coverage: atlasCoverage(coverEntries(known), areas, shown, limits),
    pairs: pairs.slice(0, PAIRS_SHOWN).map(({ a, b, by }) => ({ a: line(a, areas), b: line(b, areas), by })), pairsInAll: pairs.length, unlisted
  }
}
const coverEntries = (known: Known[]) => known.map(k => ({ stage: k.stage, category: k.facts.category, areaId: k.facts.areaId, off: k.off }))
const coverLimits = async () => {
  const { located, bookable } = await ruleLimits('R23')
  return { located: located == null ? null : Number(located), bookable: bookable == null ? null : Number(bookable) }
}

/** The grid R23 is judged by: retired kinds aren't asked for */
async function measured() {
  const org = await platformOrg()
  const db = getAdminDB()
  const { edgeMetres } = await atlasSettings()
  const [{ known, areas }, all, limits] = await Promise.all([readAtlas(org.id, edgeMetres, db), atlasCategories(db), coverLimits()])
  const categories = all.filter(c => !c.retired)
  return { known, categories, coverage: atlasCoverage(coverEntries(known), areas, categories, limits) }
}
/** What R23 is measured by (`atlas_coverage`), worked out in this one place; the measures' job reads it (#1087) */
export async function atlasMeasure() {
  return coverageParts((await measured()).coverage)
}

/**
 * What is behind R23's figure in the control room (#1246), from the atlas as
 * it is now: for the share, each open area and kind, short or not; for one
 * count (`located:<area>:<kind>`), the experiences in it. A name and a stage,
 * never a contact, a rate or a note (D455).
 */
export async function atlasBehind(part: string) {
  const { known, categories, coverage } = await measured()
  const kindName = new Map(categories.map(c => [c.key, c.name]))
  const [what, areaId, category] = part.split(':')
  if (what === 'located' || what === 'bookable') {
    const row = coverage.rows.find(r => r.areaId === areaId)
    const inCell = row && category && kindName.has(category) ? known.filter(k => k.facts.areaId === areaId && k.facts.category === category && countsAs(k, what)) : []
    return {
      cell: row ? `${row.area} · ${kindName.get(category!) ?? category}` : null,
      experiences: inCell.map(k => ({ id: k.id, name: k.facts.name, stage: k.stage })).sort((a, b) => a.name.localeCompare(b.name))
    }
  }
  return { cells: coverage.rows.flatMap(r => r.cells.map(c => ({ label: `${r.area} · ${kindName.get(c.category)}`, located: c.located, bookable: c.bookable, gap: c.gap }))) }
}

/** The organisation is asked for first, outside any transaction: with a second connection inside one, a few people at once would hold them all */
async function oneKnown(orgId: string, id: string, db: Db, settings: Settings) {
  const read = await readAtlas(orgId, settings.edgeMetres, db)
  const k = read.known.find(x => x.group.some(r => r.id === id))
  if (!k) throw atlasRefusal(404, 'No such entry')
  return { ...read, k }
}

/** One entry's page. An entry merged into another opens that one */
export async function atlasPage(id: string) {
  const db = getAdminDB()
  const settings = await atlasSettings()
  const org = await platformOrg()
  const { k, known, areas } = await oneKnown(org.id, id, db, settings)
  const [categories, apart, by, products] = await Promise.all([
    atlasCategories(db), apartIn(org.id, db),
    db.select({ verified: sql<string | null>`(select name from "user" where id = atlas_entry.verified_by)`, tried: sql<string | null>`(select name from "user" where id = atlas_entry.tried_by)` }).from(atlasEntry).where(eq(atlasEntry.id, k.id)).limit(1),
    db.select({ id: product.id, name: product.name, status: product.status }).from(product).where(and(ne(product.inStay, 'only'), or(sql`not exists (select 1 from ${atlasEntry} e where e.product_id = ${product.id})`, eq(product.id, k.facts.product?.id ?? NOBODY)))).orderBy(asc(product.name))
  ])
  const { contactName, contactPhone, ...facts } = k.facts
  return {
    ...line(k, areas), facts: { ...facts, hasName: !!contactName, hasPhone: !!contactPhone }, by: by[0] ?? { verified: null, tried: null },
    reports: k.group.map((r, i) => ({ id: r.id, first: i === 0, source: r.source, name: r.name ?? r.prospect?.name ?? '', sourceNote: r.sourceNote, scout: r.prospect?.scout ?? null, status: r.prospect?.status ?? null, on: r.createdAt.slice(0, 10), how: r.mergedInto ? r.mergedHow : null })),
    pairs: mightBeOne(known, settings.near, apart, k.id).slice(0, PAIRS_SHOWN).map(({ a, b, by }) => ({ other: line(a.id === k.id ? b : a, areas), by })),
    others: known.filter(x => x.id !== k.id).map(x => ({ id: x.id, name: x.facts.name })), categories, areas: areas.map(a => ({ id: a.id, name: a.name, open: a.open })), products
  }
}
export type AtlasPage = Awaited<ReturnType<typeof atlasPage>>

const taken = (err: unknown): never => {
  const e = err as { code?: string, cause?: { code?: string } }
  if ((e.cause?.code ?? e.code) === '23505') throw atlasRefusal(409, 'Another entry is that product already.')
  throw err
}
/** Things that aren't columns of an entry's own, checked against what is there */
async function mustExist(tx: FieldTx, orgId: string, f: AtlasChange) {
  if (f.category && !(await tx.select({ key: atlasCategory.key }).from(atlasCategory).where(and(eq(atlasCategory.key, f.category), isNull(atlasCategory.retiredAt))).limit(1)).length) throw atlasRefusal(422, 'Choose what it is.')
  if (f.areaId && !(await tx.select({ id: fieldArea.id }).from(fieldArea).where(and(eq(fieldArea.id, f.areaId), eq(fieldArea.organizationId, orgId))).limit(1)).length) throw atlasRefusal(422, 'Choose an area.')
  if (f.productId && !(await tx.select({ id: product.id }).from(product).where(and(eq(product.id, f.productId), ne(product.inStay, 'only'))).limit(1)).length) throw atlasRefusal(422, 'Choose a product.')
}

/** Adds one: only a name and what it is are needed. Answers with the entry it is, which is another's when it was known already. `by`: nobody, when a desk outside the app read of it (`lead`, #1092). `within`: what has to happen with it or not at all */
export async function addEntry(by: string | null, given: AtlasChange & { source: 'office' | 'catalogue' | 'lead' }, within?: (tx: FieldTx, id: string) => Promise<void>) {
  const { source, ...rest } = given
  const org = await platformOrg()
  if (rest.productId && !rest.name) rest.name = (await getAdminDB().select({ name: product.name }).from(product).where(eq(product.id, rest.productId)).limit(1))[0]?.name.slice(0, ATLAS_TEXT.name) ?? null
  const checked = checkAtlas(rest, today())
  if ('problem' in checked) throw atlasRefusal(422, checked.problem)
  const f = checked.fields
  if (!f.name) throw atlasRefusal(422, 'Give it a name.')
  if (!f.category) throw atlasRefusal(422, 'Choose what it is.')
  if (f.notForSale && f.productId) throw atlasRefusal(422, 'It is on sale, so it can\'t be marked not for sale.')
  const settings = await atlasSettings()
  return await getAdminDB().transaction(async (tx) => {
    await lockAtlas(tx, org.id)
    await mustExist(tx, org.id, f)
    if (source === 'lead') await notKnown(tx, org.id, f, settings.edgeMetres)
    const [row] = await tx.insert(atlasEntry).values({ ...f, source, organizationId: org.id, createdBy: by, verifiedBy: f.verifiedOn ? by : null, triedBy: f.triedOn ? by : null }).returning({ id: atlasEntry.id })
    await trace({ action: 'atlas.added', level: 'platform', userId: by, subject: { type: 'atlas_entry', id: row!.id }, facts: { source, category: f.category } }, tx)
    const id = await settle(tx, org.id, row!.id, by, settings)
    await within?.(tx, id)
    return { id, merged: id !== row!.id }
  }).catch(taken)
}

/* ---- what the guide may know (#1128, D515) ---- */

export interface GuideAreaFacts { id: string, name: string, slug: string | null, near: string }
/**
 * Every experience as the guide may know it, and the open areas: a kind, a
 * stage, the nearest town, the season, and whether it may be shown. **Never a
 * contact, a rate, a pin, a name or a note:** they stop here, so no page can
 * give them by mistake.
 */
export async function guideEntries(db: Db = getAdminDB()): Promise<{ orgId: string, entries: GuideFacts[], areas: GuideAreaFacts[] }> {
  const org = await platformOrg()
  const { edgeMetres } = await atlasSettings()
  const [{ known, areas }, slugs] = await Promise.all([readAtlas(org.id, edgeMetres, db), db.select({ id: fieldArea.id, slug: fieldArea.guideSlug }).from(fieldArea).where(eq(fieldArea.organizationId, org.id))])
  const open = new Set(areas.filter(a => a.open).map(a => a.id))
  return {
    orgId: org.id,
    entries: known.map(({ group, id, facts: f, stage, off }) => {
      const town = f.pin && townNear(f.pin, TOWNS)
      return {
        id, ids: group.map(r => r.id), prospectIds: group.flatMap(r => r.prospect ? [r.prospect.id] : []), kind: f.category, stage,
        // The atlas counts what is on sale whatever else is written; the guide doesn't (D514)
        off: off || f.notForSale,
        areaId: f.areaId && open.has(f.areaId) ? f.areaId : null, town: town ? { name: town.name, lat: town.lat, lng: town.lng } : null,
        consented: f.consent === 'yes' && !!f.consentOn, turnedDown: f.triedResult === 'no', months: f.months, days: f.days, triedOn: f.triedResult === 'good' ? f.triedOn : null,
        photosAllowed: f.photoRights === 'ours' || f.photoRights === 'allowed', product: f.product ? { slug: f.product.slug, live: f.product.live } : null
      }
    }),
    areas: areas.filter(a => a.open).map(a => ({ id: a.id, name: a.name, slug: slugs.find(x => x.id === a.id)?.slug ?? null, near: townOfArea(a, TOWNS)?.name ?? a.name }))
  }
}

/** What words for guests give away of an entry: who to ask for, or their number, by what it has now. Only whether they do: never the name or the number */
export async function guideGivesAway(id: string, text: string): Promise<boolean> {
  const { k } = await oneKnown((await platformOrg()).id, id, getAdminDB(), await atlasSettings())
  const phones = k.group.flatMap(r => [r.contactPhone, r.prospect?.contactPhone]).filter((p): p is string => !!p)
  return namesSomebody(text, k.group.flatMap(r => [r.contactName, r.prospect?.contactName])) || phones.some(p => text.replace(/\D/g, '').includes(p.slice(-9)))
}

/* ---- a tip's entry (#1110, D507) ---- */

/** A tip as it came in: a name and a kind, heard of and no more. Its pin and phone come with our answer (`provenTip()`), so nothing is located, or counted by R23, on a stranger's word */
export async function addTipEntry(tx: FieldTx, orgId: string, f: { name: string, category: string }): Promise<string> {
  await lockAtlas(tx, orgId)
  await mustExist(tx, orgId, f)
  const [row] = await tx.insert(atlasEntry).values({ ...f, source: 'tip', organizationId: orgId }).returning({ id: atlasEntry.id })
  await trace({ action: 'atlas.added', level: 'platform', subject: { type: 'atlas_entry', id: row!.id }, facts: { source: 'tip', category: f.category } }, tx)
  return row!.id
}

/** What a tip might be of what we know, the surest first; its own entry left out */
export async function likeTip(orgId: string, own: string | null, t: { name: string, category: string | null, pin: AtlasFacts['pin'], contactPhone: string | null }) {
  const settings = await atlasSettings()
  const { known, areas } = await readAtlas(orgId, settings.edgeMetres, getAdminDB())
  // With neither a pin nor a phone to compare, a name alone is still worth asking about
  return known.filter(k => !k.group.some(r => r.id === own))
    .flatMap((k) => { const same = sameExperience({ ...t, category: t.category ?? k.facts.category, product: null }, k.facts, settings.near); return same ? [{ ...line(k, areas), sure: same.sure }] : [] })
    .sort((a, b) => Number(b.sure) - Number(a.sure) || a.name.localeCompare(b.name)).slice(0, PAIRS_SHOWN)
}
/** Every experience by name, for whoever answers a tip to say which one it is */
export async function atlasNames(orgId: string) {
  const { known } = await readAtlas(orgId, 0, getAdminDB())
  return known.map(k => ({ id: k.id, name: k.facts.name })).sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Somebody looked, and it is there: the entry gets the tip's pin and phone,
 * and today as the day it was checked when we spoke to them. What the office
 * typed on it meanwhile stays. Refused when the atlas surely had it, or when
 * it was put with another entry since: that is a duplicate.
 */
export async function provenTip(tx: FieldTx, orgId: string, id: string, by: string, t: { pin: AtlasFacts['pin'], contactPhone: string | null, spoke: boolean }, settings: Settings): Promise<void> {
  await lockAtlas(tx, orgId)
  const [e] = await tx.select().from(atlasEntry).where(and(eq(atlasEntry.id, id), eq(atlasEntry.organizationId, orgId))).for('update').limit(1)
  if (!e) throw atlasRefusal(409, 'Its entry has gone from the atlas. Reload the page.', { reason: 'moved' })
  if (e.mergedInto) throw atlasRefusal(409, 'The atlas has it with another entry already, so we knew it.', { reason: 'known' })
  const set = { ...(t.pin && e.lat == null ? { lat: t.pin.lat, lng: t.pin.lng } : {}), ...(t.contactPhone && !e.contactPhone ? { contactPhone: t.contactPhone } : {}), ...(t.spoke && !e.verifiedOn ? { verifiedOn: today(), verifiedBy: by } : {}) }
  if (Object.keys(set).length) {
    await tx.update(atlasEntry).set(set).where(eq(atlasEntry.id, id))
    await trace({ action: 'atlas.changed', level: 'platform', userId: by, subject: { type: 'atlas_entry', id }, change: Object.keys(set).filter(k => k !== 'verifiedBy').map(field => ({ field, before: '-', after: '-' })) }, tx)
  }
  if (await settle(tx, orgId, id, by, settings) !== id) throw atlasRefusal(409, 'The atlas has the same name at the same place already, so we knew it.', { reason: 'known' })
}

/** The name as whoever answers has it, on the tip's own entry too, unless somebody has put another there meanwhile: what else a stranger wrote stays in neither (D507) */
export async function nameTipEntry(tx: FieldTx, orgId: string, id: string, was: string, name: string): Promise<void> {
  if (was === name) return
  await lockAtlas(tx, orgId)
  await tx.update(atlasEntry).set({ name }).where(and(eq(atlasEntry.id, id), eq(atlasEntry.organizationId, orgId), eq(atlasEntry.source, 'tip'), eq(atlasEntry.name, was)))
}
/** A number a tip gave us, taken out of the entries tips made, when whoever has it asks to be forgotten. Which ones is said, never the number */
export async function forgetTipPhones(tx: FieldTx, orgId: string, phones: string[], by: string | null): Promise<void> {
  await lockAtlas(tx, orgId)
  const rows = await tx.update(atlasEntry).set({ contactPhone: null }).where(and(eq(atlasEntry.organizationId, orgId), eq(atlasEntry.source, 'tip'), inArray(atlasEntry.contactPhone, phones))).returning({ id: atlasEntry.id })
  for (const { id } of rows) await trace({ action: 'atlas.changed', level: 'platform', userId: by ?? undefined, subject: { type: 'atlas_entry', id }, change: [{ field: 'contactPhone', before: '-', after: '-' }] }, tx)
}
/** The names of the entries tips made that have this number */
export async function tipEntriesWith(orgId: string, phone: string): Promise<Array<{ name: string, on: Date }>> {
  return (await getAdminDB().select({ name: atlasEntry.name, on: atlasEntry.createdAt }).from(atlasEntry).where(and(eq(atlasEntry.organizationId, orgId), eq(atlasEntry.source, 'tip'), eq(atlasEntry.contactPhone, phone)))).map(e => ({ name: e.name ?? 'A place', on: e.on }))
}

/** A tip that wasn't there takes its entry with it, unless somebody has put anything on it or with it since */
export async function dropTipEntry(tx: FieldTx, orgId: string, id: string, by: string): Promise<boolean> {
  await lockAtlas(tx, orgId)
  const [gone] = await tx.delete(atlasEntry).where(and(eq(atlasEntry.id, id), eq(atlasEntry.organizationId, orgId), eq(atlasEntry.source, 'tip'), sql`${atlasEntry.updatedAt} = ${atlasEntry.createdAt}`,
    isNull(atlasEntry.mergedInto), isNull(atlasEntry.productId), sql`not exists (select 1 from ${atlasEntry} x where x.merged_into = ${id}::uuid)`)).returning({ id: atlasEntry.id })
  if (gone) await trace({ action: 'atlas.removed', level: 'platform', userId: by, subject: { type: 'atlas_entry', id }, facts: { source: 'tip' } }, tx)
  return !!gone
}

/** What came of some tips' entries: the experience each is part of now, how far it has come, its product and the scouts' prospects in it, when we first heard of it, and whose number is on it, to be compared and never shown. Never a rate or a note */
export async function tipEntries(orgId: string, ids: string[], db: Db = getAdminDB()) {
  const wanted = new Set(ids)
  if (!wanted.size) return new Map<string, { id: string, name: string, stage: AtlasStage, productId: string | null, live: boolean, prospects: string[], heardAt: string, contactPhone: string | null }>()
  const { known } = await readAtlas(orgId, 0, db)
  return new Map(known.flatMap(k => k.group.filter(r => wanted.has(r.id)).map(r => [r.id, { id: k.id, name: k.facts.name, stage: k.stage, productId: k.facts.product?.id ?? null, live: !!k.facts.product?.live, prospects: k.group.flatMap(x => x.prospect ? [x.prospect.id] : []), heardAt: k.group.map(x => x.createdAt).sort()[0]!, contactPhone: k.facts.contactPhone }] as const)))
}
/** The reports of the experiences these scouts' prospects are part of: a tip may be among them */
export async function reportsOf(orgId: string, id: string, db: Db = getAdminDB()): Promise<string[]> {
  return groupAtlas(await readRows(orgId, db)).find(g => g.some(r => r.id === id || r.prospect?.id === id))?.map(r => r.id) ?? []
}

/**
 * A lead is read somewhere, so it has no pin or phone to be merged by (D453):
 * the same name and kind, in the same area or with either's not known, is one
 * we have. Under the atlas's lock, so two at once make one.
 */
async function notKnown(tx: FieldTx, orgId: string, f: AtlasChange, edgeMetres: number) {
  const { known } = await readAtlas(orgId, edgeMetres, tx)
  const same = known.find(k => nameKey(k.facts.name) === nameKey(f.name!) && k.facts.category === f.category && (!f.areaId || !k.facts.areaId || k.facts.areaId === f.areaId))
  if (same) throw atlasRefusal(409, `${f.name} is in the atlas already.`, { id: same.id })
}

/** What an entry's page can change: only what is sent, so a page left open never puts back what someone else wrote since */
const FIELDS = ['name', 'category', 'sourceNote', 'areaId', 'lat', 'lng', 'contactName', 'contactPhone', 'about', 'rates', 'rateInWriting', 'days', 'places', 'papers', 'meetingLat', 'meetingLng', 'meetingNote', 'months', 'seasonNote', 'accessNote', 'consentWho', 'consent', 'consentOn', 'notForSale', 'notSold', 'notPhotographed', 'photoRights', 'photoRightsNote', 'verifiedOn', 'triedOn', 'triedResult', 'triedNote', 'productId']

/** What an entry says for one of `FIELDS`, all its reports taken together */
function said(f: AtlasFacts, key: string): unknown {
  if (key === 'lat' || key === 'lng') return f.pin?.[key] ?? null
  if (key === 'meetingLat' || key === 'meetingLng') return f.meeting?.[key === 'meetingLat' ? 'lat' : 'lng'] ?? null
  if (key === 'productId') return f.product?.id ?? null
  return f[key as keyof AtlasFacts] ?? null
}
const NOT_ASKED = new Set<unknown>([null, false, 'not_asked', ''])
const says = (v: unknown) => Array.isArray(v) ? v.length > 0 : !NOT_ASKED.has(v)
const RULES_GIVEN = ['notSold', 'notPhotographed'] as const

export async function changeEntry(by: string, id: string, given: AtlasChange) {
  const checked = checkAtlas(given, today())
  if ('problem' in checked) throw atlasRefusal(422, checked.problem)
  const f = checked.fields
  const sent = { ...f }
  const settings = await atlasSettings()
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    await lockAtlas(tx, org.id)
    const { k } = await oneKnown(org.id, id, tx, settings)
    // An entry merged since the page was opened: its answers are the other's now
    if (k.id !== id) throw atlasRefusal(409, 'It was merged with another entry since you opened it. Reload the page.')
    // Lines another report gave are shown with this one's; they stay that report's own
    for (const key of RULES_GIVEN) {
      const theirs = new Set(k.group.filter(r => r.id !== id).flatMap(r => r[key]?.split('\n') ?? []))
      if (key in f && theirs.size) f[key] = f[key]?.split('\n').filter(l => !theirs.has(l)).join('\n') || null
    }
    const [was] = await tx.select().from(atlasEntry).where(eq(atlasEntry.id, id)).for('update').limit(1)
    const own = was!.prospectId !== null
    // Emptied: a scout's entry reads its scout's answer again; any other must keep a name and a kind
    if (!own && (f.name === null || f.category === null)) throw atlasRefusal(422, f.name === null ? 'Give it a name.' : 'Choose what it is.')
    await mustExist(tx, org.id, f)
    const change = fieldsChanged(was as unknown as Record<string, unknown>, { ...was, ...f } as unknown as Record<string, unknown>, FIELDS)
    // Nothing nobody may sell is tied to something on sale: here, and below with what was merged into it
    const next = { ...was!, ...f }
    if (next.notForSale && next.productId) throw atlasRefusal(422, f.notForSale ? 'It is tied to something guests can book. Take that off first.' : 'It is marked not for sale. Change that first.')
    if (change.length) await tx.update(atlasEntry).set({ ...f, ...('verifiedOn' in f ? { verifiedBy: f.verifiedOn ? by : null } : {}), ...('triedOn' in f ? { triedBy: f.triedOn ? by : null } : {}) }).where(eq(atlasEntry.id, id))
    const after = (await oneKnown(org.id, id, tx, settings)).k
    if ((after.facts.product && after.facts.notForSale) || after.group.filter(r => r.product).length > 1) throw atlasRefusal(422, 'An entry merged into this one is on sale already, or not for sale. Separate it first.')
    // Another report's answer stands over what was sent: say so, rather than "Saved" with nothing changed
    const over = after.group.find(r => r.id !== id && Object.keys(given).some((key) => {
      const theirs = key === 'productId' ? r.product?.id ?? null : r[key as keyof AtlasRow]
      if (!says(theirs)) return false
      if ((RULES_GIVEN as readonly string[]).includes(key)) return String(theirs).split('\n').some(l => !(sent[key as 'notSold'] ?? '').split('\n').includes(l))
      return sameAnswer(said(after.facts, key), theirs) && !sameAnswer(theirs, sent[key as keyof AtlasChange])
    }))
    if (over) throw atlasRefusal(422, `${over.name ?? over.prospect?.name}, merged into this one, says something else. Separate it first, or change it there.`)
    if (!change.length) return { id, changed: false }
    // Which answers, never what they say: a rate, a pin and a contact are what the atlas is for keeping
    await trace({ action: 'atlas.changed', level: 'platform', userId: by, subject: { type: 'atlas_entry', id }, facts: after.stage !== k.stage ? { from: k.stage, to: after.stage } : null, change: change.map(c => ({ field: c.field, before: '-', after: '-' })) }, tx)
    const about = change.some(c => ['name', 'category', 'lat', 'lng', 'contactPhone'].includes(c.field))
    return { id: about ? await settle(tx, org.id, id, by, settings) : id, changed: true }
  }).catch(taken)
}

/** Somebody says two are one: `id` becomes part of `into`. Undone with `separate()` */
export async function mergeEntries(by: string, id: string, into: string) {
  const settings = await atlasSettings()
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    await lockAtlas(tx, org.id)
    const [a, b] = [(await oneKnown(org.id, id, tx, settings)).k, (await oneKnown(org.id, into, tx, settings)).k]
    if (a.id === b.id) return { id: b.id }
    if (a.facts.product && b.facts.product) throw atlasRefusal(409, 'Guests can book each of these, so they are two experiences.')
    if ((a.facts.product && b.facts.notForSale) || (b.facts.product && a.facts.notForSale)) throw atlasRefusal(409, 'One of these is on sale and the other is marked not for sale. Put that right first.')
    await tx.update(atlasEntry).set({ mergedInto: b.id, mergedHow: 'person' }).where(eq(atlasEntry.id, a.id))
    // They were called two things once; now they aren't
    const ids = [a.group.map(r => r.id), b.group.map(r => r.id)] as const
    await tx.delete(atlasApart).where(sql`(${inArray(atlasApart.a, ids[0])} and ${inArray(atlasApart.b, ids[1])}) or (${inArray(atlasApart.a, ids[1])} and ${inArray(atlasApart.b, ids[0])})`)
    await trace({ action: 'atlas.merged', level: 'platform', userId: by, subject: { type: 'atlas_entry', id: a.id }, facts: { into: b.id, how: 'person' } }, tx)
    return { id: b.id }
  })
}

/** Two are two things: a merge is undone, or a suggestion put away. Kept, so they are never merged or suggested again */
export async function separate(by: string, id: string, from: string) {
  const settings = await atlasSettings()
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    await lockAtlas(tx, org.id)
    const { k, known } = await oneKnown(org.id, id, tx, settings)
    const other = known.find(x => x.group.some(r => r.id === from))
    if (!other || id === from) throw atlasRefusal(404, 'No such entry')
    if (other.id === k.id) {
      const row = k.group.find(r => r.id === id)!
      if (!row.mergedInto) throw atlasRefusal(409, 'The others were merged into this one. Separate one of them instead.')
      from = row.mergedInto
      await tx.update(atlasEntry).set({ mergedInto: null, mergedHow: null }).where(eq(atlasEntry.id, id))
    }
    const [a, b] = id < from ? [id, from] : [from, id]
    await tx.insert(atlasApart).values({ a, b, organizationId: org.id, saidBy: by }).onConflictDoNothing()
    await trace({ action: 'atlas.separated', level: 'platform', userId: by, subject: { type: 'atlas_entry', id }, facts: { into: from } }, tx)
    return { id }
  })
}

/** The contact, to a named person, once it is written down that they looked: no line, no contact */
export async function openContact(by: string, id: string) {
  const { k } = await oneKnown((await platformOrg()).id, id, getAdminDB(), await atlasSettings())
  if (!await trace({ action: 'atlas.contact_opened', level: 'platform', userId: by, subject: { type: 'atlas_entry', id: k.id } })) throw atlasRefusal(503, 'That couldn\'t be written down, so it isn\'t shown. Try again.')
  return { contactName: k.facts.contactName, contactPhone: k.facts.contactPhone }
}

/** Every entry the filter gives, contacts, rates and test notes with them; written down with why before a line is given */
export async function atlasExport(by: string, reason: string, ids: string[] | null) {
  const org = await platformOrg()
  const db = getAdminDB()
  const { edgeMetres } = await atlasSettings()
  const [{ known, areas }, categories] = await Promise.all([readAtlas(org.id, edgeMetres, db), atlasCategories(db)])
  const wanted = ids && new Set(ids)
  const lines = known.filter(k => !wanted || wanted.has(k.id))
  if (!await trace({ action: 'atlas.exported', level: 'platform', userId: by, facts: { items: lines.length }, words: { reason } })) throw atlasRefusal(503, 'The download couldn\'t be recorded, so there is none. Try again.')
  return lines.map(k => ({ ...k, area: areas.find(a => a.id === k.facts.areaId)?.name ?? '', kind: categories.find(c => c.key === k.facts.category)?.name ?? k.facts.category }))
}

/* ---- what an experience can be ---- */

const nameOf = (typed: string) => {
  const name = typed.replace(/\s+/g, ' ').trim()
  if (name.length < 2 || name.length > ATLAS_TEXT.category) throw atlasRefusal(422, `Give it a name of 2 to ${ATLAS_TEXT.category} characters.`)
  return name
}
const twice = (err: unknown): never => {
  const e = err as { code?: string, cause?: { code?: string } }
  if ((e.cause?.code ?? e.code) === '23505') throw atlasRefusal(409, 'There is already a kind with that name.')
  throw err
}
export async function addCategory(by: string, typed: string) {
  const name = nameOf(typed)
  const slug = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 34).replace(/-+$/, '')
  return await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('atlas_category'))`)
    const all = await tx.select({ key: atlasCategory.key, position: atlasCategory.position }).from(atlasCategory)
    // A key is what entries hold, so one that was used once is never used for something else
    let key = slug.length > 1 ? slug : 'kind'
    for (let n = 2; all.some(c => c.key === key); n++) key = `${slug.length > 1 ? slug : 'kind'}-${n}`
    await tx.insert(atlasCategory).values({ key, name, position: Math.max(0, ...all.map(c => c.position)) + 1 })
    await trace({ action: 'atlas.category_added', level: 'platform', userId: by, facts: { category: key } }, tx)
    return { key }
  }).catch(twice)
}
/** Renamed, retired or brought back. Entries in a retired one keep it, and nobody can choose it any more */
export async function changeCategory(by: string, key: string, change: { name?: string, retired?: boolean }) {
  const name = change.name === undefined ? undefined : nameOf(change.name)
  return await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('atlas_category'))`)
    const all = await tx.select().from(atlasCategory)
    const was = all.find(c => c.key === key)
    if (!was) throw atlasRefusal(404, 'No such kind')
    if (change.retired && !was.retiredAt && all.filter(c => !c.retiredAt).length === 1) throw atlasRefusal(409, 'Keep at least one kind.')
    const next = { name: name ?? was.name, retiredAt: change.retired === undefined ? was.retiredAt : change.retired ? was.retiredAt ?? new Date() : null }
    if (next.name === was.name && !next.retiredAt === !was.retiredAt) return { key }
    await tx.update(atlasCategory).set(next).where(eq(atlasCategory.key, key))
    await trace({ action: !next.retiredAt === !was.retiredAt ? 'atlas.category_changed' : next.retiredAt ? 'atlas.category_retired' : 'atlas.category_back', level: 'platform', userId: by, facts: { category: key } }, tx)
    return { key }
  }).catch(twice)
}
