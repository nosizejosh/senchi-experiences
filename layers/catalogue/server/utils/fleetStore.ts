import type { H3Event } from 'h3'
import { and, asc, count, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { file, organization, orgApplication, settingChange, user as userTable, vehicle, vehiclePaper } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { emailAboutOrg, ownersAndAdmins } from '~~/server/utils/orgEmail'
import { requireOrgAccess } from '~~/server/utils/orgKinds'
import { allowRequest } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { fieldsChanged } from '../../../activity/shared/utils/activity'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { requireTwoStep } from '../../../booking/server/utils/twoStep'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { destroyGuestPhoto, drawGuestPhoto, storeGuestPhoto } from '../../../files/server/utils/guestPhoto'
import { CAR_PAPERS, carGoes, carNeeds, cleanPlate, clearedWords, FLEET_HOME, fleetChoices, needsYes, plateKey, tidyPrice, vehicleProblems, type CarNeeds, type CarPaperKind, type FleetCar, type Sold, type VehicleInput, type VehicleProblem } from '../../shared/utils/fleet'
import { FLEET_RULES } from '../../shared/utils/fleetRules'
import { LISTING_PHOTO_LEAST_WIDTH, LISTING_PHOTO_WORDS } from '../../shared/utils/listingPhoto'
import { OWN_PHOTO_WIDTHS } from '../../shared/utils/photos'
import { canEditApplication, type ApplicationStatus } from '../../../shared/shared/utils/orgApplication'
import { carApplicant, NOT_TAKING_CARS } from './fleetApplicant'
import { fleetList } from './fleetLists'
import { syncFleetProducts } from './fleetSale'

/**
 * An owner's cars (#1118, D527, D528): added, changed, off the road, no longer
 * theirs; their papers and photos; and 82Brands' yes. docs/code/97-fleet.md
 */
export type VehicleRow = typeof vehicle.$inferSelect
type PaperRow = typeof vehiclePaper.$inferSelect
type Org = typeof organization.$inferSelect
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
const fail = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage, data })

/**
 * Whose cars: the organisation in `?slug=`, which must be a host, a partner,
 * or somebody who has applied to hire theirs out (#1120): they list cars while
 * they fill it in, and add papers until they have an answer. Its members
 * read, its owners and admins write; a sys-admin who isn't a member reads
 * only, and answers in System.
 */
export async function requireFleet(event: H3Event, o: { write?: boolean | 'papers' | 'photos' } = {}) {
  const slug = String(getQuery(event).slug ?? '')
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) throw fail(400, 'Which organisation? Add ?slug=')
  const access = await requireOrgAccess(event, slug)
  setHeader(event, 'cache-control', 'private, no-store')
  const applicant = takenOn(access.org) ? null : await carApplicant(access.org.id)
  if (!takenOn(access.org) && !applicant) throw fail(404, 'No cars here')
  const runs = access.role === 'owner' || access.role === 'admin'
  if (o.write && !runs) throw fail(403, 'Only its owners and admins can change its cars')
  if (!applicant) return { ...access, applicant, canEdit: runs, canPaper: runs }
  const open = (await rulesNow(FLEET_RULES)).ownersApply === 'yes'
  const canEdit = runs && open && canEditApplication(applicant.status)
  const canPaper = runs && open && (canEdit || applicant.status === 'submitted')
  if (o.write) {
    if (!open) throw fail(409, NOT_TAKING_CARS)
    if (o.write === 'photos') throw fail(409, 'Add photos once 82Brands has said yes to you.')
    if (o.write === 'papers' ? !canPaper : !canEdit) throw fail(409, applicant.status === 'submitted' ? 'You can\'t change your cars while we read your application, but you can add papers.' : 'Your application is closed, so its cars can\'t be changed.')
  }
  return { ...access, applicant, canEdit, canPaper }
}
const takenOn = (org: Pick<Org, 'isHost' | 'isPartner'>) => org.isHost || org.isPartner
/** Asked again in each write, under the application's lock: it may have been sent from another phone, or answered, since. First of all locks, as a decision takes them */
async function stillApplying(tx: Tx, org: Org, what: 'cars' | 'papers' = 'cars') {
  if (takenOn(org)) return
  const [a] = await tx.select({ status: orgApplication.status }).from(orgApplication).where(and(eq(orgApplication.organizationId, org.id), eq(orgApplication.kind, 'rides'))).for('update').limit(1)
  const status = a?.status as ApplicationStatus | undefined
  if (!status || !(canEditApplication(status) || (what === 'papers' && status === 'submitted'))) throw fail(409, 'Your application was sent or answered meanwhile. Reload the page.')
}

/** A host answers for its own cars; a partner's wait for 82Brands */
const ownYes = (org: Pick<Org, 'isHost'>) => org.isHost

export async function fleetSettings(org: Pick<Org, 'placeCountry'>) {
  const [rules, types, areas] = await Promise.all([rulesNow(FLEET_RULES), fleetList('types'), fleetList('areas')])
  const country = areas.value[org.placeCountry ?? FLEET_HOME] ?? areas.value[FLEET_HOME]
  return { rules, types: types.value, areas: country, needs: carNeeds(rules) }
}

const asCar = (v: VehicleRow, papers: PaperRow[]): FleetCar => ({
  id: v.id, type: v.type, seats: v.seats, price: v.price, offRoad: !!v.offRoadSince, retired: !!v.retiredAt, cleared: !!v.clearedAt,
  papers: papers.filter(p => p.vehicleId === v.id && !p.archivedAt && !p.refusedAt).map(p => ({ kind: p.kind, expiresOn: p.expiresOn, checked: !!p.checkedAt }))
})
const paperView = (p: PaperRow) => ({ id: p.id, kind: p.kind as CarPaperKind, expiresOn: p.expiresOn, fileId: p.fileId, state: p.refusedAt ? 'refused' as const : p.checkedAt ? 'checked' as const : 'waiting' as const, note: p.refusedNote, sentAt: p.createdAt.toISOString(), checkedOn: p.checkedAt?.toISOString().slice(0, 10) ?? null })
/** One car as its owner and 82Brands read it: the only place its plate is given */
function carView(v: VehicleRow, papers: PaperRow[], needs: CarNeeds, today: string) {
  return {
    id: v.id, type: v.type, seats: v.seats, make: v.make, model: v.model, year: v.year, colour: v.colour, plate: v.plate, airCon: v.airCon, bigBags: v.bigBags, childSeats: v.childSeats,
    photos: v.photoIds, price: v.price, offRoad: !!v.offRoadSince, cleared: !!v.clearedAt, asked: v.asked, askedNote: v.askedNote, seenAt: v.updatedAt.toISOString(),
    papers: papers.filter(p => p.vehicleId === v.id && !p.archivedAt).map(paperView), goes: carGoes(asCar(v, papers), needs, today)
  }
}
export type CarView = ReturnType<typeof carView>

async function rowsOf(orgId: string, db: Pick<Tx, 'select'> = getAdminDB()) {
  return await Promise.all([
    db.select().from(vehicle).where(and(eq(vehicle.organizationId, orgId), isNull(vehicle.retiredAt))).orderBy(asc(vehicle.seats), asc(vehicle.make), asc(vehicle.model), asc(vehicle.plateKey)),
    db.select().from(vehiclePaper).where(eq(vehiclePaper.organizationId, orgId)).orderBy(desc(vehiclePaper.expiresOn), desc(vehiclePaper.createdAt))
  ])
}

export async function fleetView(org: Org, home: string | null = null) {
  const [[cars, papers], s, { checkWarnDays }] = await Promise.all([rowsOf(org.id), fleetSettings(org), rulesNow(REMINDER_RULES)])
  const today = ghanaToday()
  return {
    today, warnDays: checkWarnDays, ownYes: ownYes(org), types: s.types, areas: s.areas ?? { name: '', cities: [], regions: [] }, area: [home, org.placeRegion].find(a => a && [...(s.areas?.cities ?? []), ...(s.areas?.regions ?? [])].includes(a)) ?? null,
    limits: s.rules, needed: s.needs.papers, cars: cars.map(v => carView(v, papers, s.needs, today)),
    choices: fleetChoices(cars.map(v => asCar(v, papers)), s.needs, today)
  }
}

/** This owner's car, still on its list; another owner's is not found */
async function theirs(db: Pick<Tx, 'select'>, orgId: string, id: string, lock = false): Promise<VehicleRow> {
  const q = db.select().from(vehicle).where(and(eq(vehicle.id, id), eq(vehicle.organizationId, orgId), isNull(vehicle.retiredAt))).limit(1)
  const [v] = lock ? await q.for('update') : await q
  if (!v) throw fail(404, 'That car isn\'t on this list')
  return v
}

/** Somebody else on the same list has this plate */
async function plateTaken(tx: Tx, orgId: string, key: string, but?: string) {
  const [v] = await tx.select({ id: vehicle.id }).from(vehicle).where(and(eq(vehicle.organizationId, orgId), eq(vehicle.plateKey, key), isNull(vehicle.retiredAt), but ? ne(vehicle.id, but) : undefined)).limit(1)
  return !!v
}
const PLATE_TWICE = 'You already have a car with that number plate'

/** What a car is sold as, kept as it changes, with who and why: where a product's price history is (D326) */
async function keepSold(tx: Tx, id: string, before: Sold | null, after: Sold, reason: string, userId: string) {
  await tx.insert(settingChange).values({ key: `vehicle.price@${id}`, before, after, reason, changedBy: userId })
}
export async function soldHistory(id: string, types: Awaited<ReturnType<typeof fleetSettings>>['types']) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, at: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy)).where(eq(settingChange.key, `vehicle.price@${id}`)).orderBy(desc(settingChange.createdAt)).limit(30)
  return rows.map((r) => {
    const [before, after] = [r.before as Sold | null, r.after as Sold]
    return { id: r.id, at: r.at.toISOString(), by: r.by ?? 'Someone', reason: r.reason, changes: before ? needsYes(before, after).map(f => clearedWords(f, before[f], after[f], types)) : [] }
  })
}
const soldAs = (v: Pick<VehicleRow, 'type' | 'seats' | 'price'>): Sold => ({ type: v.type, seats: v.seats, price: v.price })
const thisYear = () => Number(ghanaToday().slice(0, 4))
/** As it is stored: names tidied, the plate as it is written, one way of pricing and nothing else */
function tidyCar(i: VehicleInput) {
  const t = (s: string) => s.trim().replace(/\s+/g, ' ')
  const plate = cleanPlate(i.plate)!
  return { type: i.type, seats: i.seats, make: t(i.make), model: t(i.model), year: i.year, colour: t(i.colour), plate, plateKey: plateKey(plate), airCon: i.airCon, bigBags: i.bigBags, childSeats: i.childSeats, price: i.price ? tidyPrice(i.price) : null }
}

/** `quiet`: one of a sheet's rows; `saveSheet()` counts the cars again and tells us once, at its end */
export async function addVehicle(org: Org, input: VehicleInput, userId: string, quiet = false) {
  const s = await fleetSettings(org)
  const problems = vehicleProblems(input, { types: s.types, areas: s.areas, limits: s.rules, thisYear: thisYear() })
  if (problems.length) throw fail(422, problems[0]!.message, { problems })
  const car = tidyCar(input)
  const id = uuidv7()
  await getAdminDB().transaction(async (tx) => {
    await stillApplying(tx, org)
    // Locked, so two saves side by side can't pass the most, nor put one plate on twice
    await tx.select({ id: organization.id }).from(organization).where(eq(organization.id, org.id)).for('update')
    const [held] = await tx.select({ n: count() }).from(vehicle).where(and(eq(vehicle.organizationId, org.id), isNull(vehicle.retiredAt)))
    const most = takenOn(org) ? s.rules.mostCars : Math.min(s.rules.mostCars, s.rules.applicantCars)
    if ((held?.n ?? 0) >= most) throw fail(409, takenOn(org) ? `A list holds ${most} cars. Take one off it first, or ask 82Brands for more room.` : `List up to ${most} cars for now. Add the rest once 82Brands has said yes to you.`)
    if (await plateTaken(tx, org.id, car.plateKey)) throw fail(409, PLATE_TWICE, { problems: [{ field: 'plate', message: PLATE_TWICE }] })
    await tx.insert(vehicle).values({ id, organizationId: org.id, ...car, createdBy: userId, ...(ownYes(org) ? { clearedAt: new Date(), clearedBy: userId } : {}) })
  })
  await trace({ action: 'vehicle.added', userId, subject: { type: 'vehicle', id } })
  if (quiet) return { id, tell: !ownYes(org) && !!car.price }
  await syncFleetProducts({ ownerId: org.id, userId, reason: 'cars changed' })
  if (!ownYes(org) && car.price) await tellUs(org)
  return { id, tell: false }
}

export interface VehicleChange { car?: VehicleInput, offRoad?: boolean, seenAt: string, reason?: string }

/**
 * Changes a car. What it is sold as (its type, seats and price) is changed as
 * a product's price is once 82Brands has said yes to it (D292, D326): a
 * partner's waits while guests see the old one; a host's own takes effect with
 * two-step sign-in and a reason. Everything else is at once.
 */
export async function changeVehicle(org: Org, id: string, c: VehicleChange, userId: string, quiet = false) {
  const s = await fleetSettings(org)
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    await stillApplying(tx, org)
    const v = await theirs(tx, org.id, id, true)
    if (v.updatedAt.toISOString() !== new Date(c.seenAt).toISOString()) throw fail(409, 'This car changed since you opened it. Reload the page, then make your change again.')
    const set: Partial<typeof vehicle.$inferInsert> = {}
    let waits = false
    let papersBack = false
    if (c.car) {
      // A rule made stricter since says nothing about what isn't being changed
      const was = { ...v, ...(v.asked ?? {}) }
      const problems = vehicleProblems(c.car, { types: s.types, areas: s.areas, limits: s.rules, thisYear: thisYear() })
        .filter(p => p.field === 'price' ? needsYes(soldAs(was), c.car!).includes('price') : c.car![p.field] !== was[p.field] || (p.field === 'childSeats' && c.car!.seats !== was.seats))
      if (problems.length) throw fail(422, problems[0]!.message, { problems })
      const { type, seats, price, ...rest } = tidyCar(c.car)
      if (rest.plateKey !== v.plateKey && await plateTaken(tx, org.id, rest.plateKey, id)) throw fail(409, PLATE_TWICE, { problems: [{ field: 'plate', message: PLATE_TWICE }] })
      Object.assign(set, rest)
      // Its papers were read against the old plate: 82Brands reads them again, and it can't go until then
      if (rest.plateKey !== v.plateKey && !ownYes(org)) {
        const back = await tx.update(vehiclePaper).set({ checkedAt: null, checkedBy: null }).where(and(eq(vehiclePaper.vehicleId, id), isNull(vehiclePaper.archivedAt), isNotNull(vehiclePaper.checkedAt))).returning({ id: vehiclePaper.id })
        papersBack = back.length > 0
      }
      const next: Sold = { type, seats, price }
      const changed = needsYes(soldAs(v), next)
      if (!v.clearedAt) Object.assign(set, next)
      else if (!changed.length) Object.assign(set, { asked: null, askedAt: null })
      else if (!price) throw fail(422, 'Give its price. To stop it being hired, take it off the road.', { problems: [{ field: 'price', message: 'Give its price.' }] })
      else if (ownYes(org)) {
        await requireTwoStep(userId, 'change what a car is sold as', tx)
        if ((c.reason?.length ?? 0) < 3) throw fail(400, 'Say why it changes, in a few words (up to 300 characters).', { changes: changed.map(f => clearedWords(f, soldAs(v)[f], next[f], s.types)) })
        await keepSold(tx, id, soldAs(v), next, c.reason!, userId)
        // Whatever it asked 82Brands while it was a partner is answered by this
        Object.assign(set, next, { asked: null, askedAt: null, askedNote: null })
      }
      // The same ask sent twice is one ask: who asked first keeps their place
      else if (!v.asked || needsYes(v.asked, next).length) {
        Object.assign(set, { asked: next, askedAt: new Date(), askedNote: null })
        waits = true
      }
    }
    if (c.offRoad !== undefined && c.offRoad !== !!v.offRoadSince) set.offRoadSince = c.offRoad ? new Date() : null
    const [now] = await tx.update(vehicle).set({ ...set, updatedAt: new Date() }).where(eq(vehicle.id, id)).returning()
    return { before: v, now: now!, waits, tell: waits || papersBack || (!now!.clearedAt && !v.price && !!now!.price) }
  })
  await trace({ action: out.waits ? 'vehicle.asked' : 'vehicle.changed', userId, subject: { type: 'vehicle', id }, change: fieldsChanged(out.before, out.now, ['type', 'seats', 'price', 'make', 'model', 'year', 'colour', 'plate', 'airCon', 'bigBags', 'childSeats', 'offRoadSince', 'asked']) })
  const done = { waits: out.waits, seenAt: out.now.updatedAt.toISOString(), tell: out.tell }
  if (quiet) return done
  await syncFleetProducts({ ownerId: org.id, userId, reason: 'cars changed' })
  if (out.tell) await tellUs(org)
  return done
}

/** One row of a sheet, answered: saved, or what stopped it, in words its owner reads beside it */
export type SheetResult = { key: string, ok: true, waits: boolean } | { key: string, ok: false, message: string, problems: VehicleProblem[] }

/**
 * Saves the rows of a spreadsheet, or the cars a price is set for together
 * (#1119, D529): each by itself, so one that can't be kept never loses the
 * others. A row with an id changes that car as `changeVehicle()` does, with
 * the version read; one without is added. The same rules, said once more here
 * whatever the page found.
 */
export async function saveSheet(org: Org, rows: { key: string, id?: string, seenAt?: string, car: VehicleInput }[], reason: string | undefined, userId: string): Promise<SheetResult[]> {
  const out: SheetResult[] = []
  let tell = false
  try {
    for (const r of rows) {
      try {
        const did = r.id ? await changeVehicle(org, r.id, { car: r.car, seenAt: r.seenAt!, reason }, userId, true) : { waits: false, ...await addVehicle(org, r.car, userId, true) }
        tell ||= did.tell
        out.push({ key: r.key, ok: true, waits: did.waits })
      }
      catch (e) {
        const err = e as { statusCode?: number, statusMessage?: string, data?: { problems?: VehicleProblem[] } }
        if (!err.statusCode || err.statusCode >= 500) console.error('[fleet] a row of a sheet wasn\'t saved:', e instanceof Error ? e.name : 'error')
        out.push({ key: r.key, ok: false, message: err.statusCode && err.statusCode < 500 ? err.statusMessage ?? 'This row wasn\'t saved' : 'Something went wrong on our side. Save this row again.', problems: err.data?.problems ?? [] })
      }
    }
  }
  finally {
    // The rows are saved by now, and their owner hears so: what follows from them is logged when it fails, and the next save or the daily look does it again
    const after = async (what: string, work: () => Promise<unknown>) => { try { await work() } catch (e) { console.error(`[fleet] after a sheet, ${what} failed:`, e instanceof Error ? e.name : 'error') } }
    if (out.some(r => r.ok)) await after('counting the cars', () => syncFleetProducts({ ownerId: org.id, userId, reason: 'cars changed' }))
    if (tell) await after('telling 82Brands', () => tellUs(org))
  }
  return out
}

/** The owner no longer has it: off the list, its past trips kept */
export async function retireVehicle(org: Org, id: string, userId: string) {
  await getAdminDB().transaction(async (tx) => {
    await stillApplying(tx, org)
    await theirs(tx, org.id, id, true)
    // An applicant's car has no past trips to keep it for
    if (takenOn(org)) await tx.update(vehicle).set({ retiredAt: new Date(), asked: null, askedAt: null }).where(eq(vehicle.id, id))
    else await tx.delete(vehicle).where(eq(vehicle.id, id))
  })
  await trace({ action: 'vehicle.retired', userId, subject: { type: 'vehicle', id } })
  await syncFleetProducts({ ownerId: org.id, userId, reason: 'cars changed' })
}

// ---- Papers

/** No paper a car needs is given for longer than this; a later day is a slip */
const PAPER_YEARS = 3
export const paperDayProblem = (day: string, today: string) => !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`)) || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day
  ? 'Give its last day.'
  : day < today ? 'That day has passed. Add the new one.' : day > `${Number(today.slice(0, 4)) + PAPER_YEARS}${today.slice(4)}` ? `That is more than ${PAPER_YEARS} years away. Check the day.` : null

export async function addCarPaper(org: Org, vehicleId: string, p: { kind: CarPaperKind, expiresOn: string, fileId: string }, userId: string) {
  const problem = paperDayProblem(p.expiresOn, ghanaToday())
  if (problem) throw fail(400, problem)
  const own = ownYes(org)
  const id = uuidv7()
  await getAdminDB().transaction(async (tx) => {
    await stillApplying(tx, org, 'papers')
    await theirs(tx, org.id, vehicleId, true)
    const [doc] = await tx.select({ id: file.id }).from(file).where(and(eq(file.id, p.fileId), eq(file.organizationId, org.id), eq(file.isActive, true))).limit(1)
    if (!doc) throw fail(400, 'That paper isn\'t in your Files')
    // One waiting at a time of a kind: a better photo takes the place of the one nobody has looked at
    await tx.update(vehiclePaper).set({ archivedAt: new Date() }).where(and(eq(vehiclePaper.vehicleId, vehicleId), eq(vehiclePaper.kind, p.kind), isNull(vehiclePaper.checkedAt), isNull(vehiclePaper.archivedAt)))
    await tx.insert(vehiclePaper).values({ id, organizationId: org.id, vehicleId, ...p, sentBy: userId, ...(own ? { checkedAt: new Date(), checkedBy: userId } : {}) })
  })
  await trace({ action: 'vehicle.paper_added', userId, subject: { type: 'vehicle', id: vehicleId }, facts: { kind: p.kind, expiresOn: p.expiresOn } })
  await syncFleetProducts({ ownerId: org.id, userId, reason: 'cars changed' })
  if (!own) await tellUs(org)
  return { id }
}

export async function removeCarPaper(org: Org, vehicleId: string, paperId: string, userId: string) {
  const db = getAdminDB()
  await theirs(db, org.id, vehicleId)
  const [gone] = await db.update(vehiclePaper).set({ archivedAt: new Date() })
    .where(and(eq(vehiclePaper.id, paperId), eq(vehiclePaper.vehicleId, vehicleId), eq(vehiclePaper.organizationId, org.id), isNull(vehiclePaper.archivedAt))).returning({ kind: vehiclePaper.kind })
  if (!gone) throw fail(404, 'That paper isn\'t there')
  await trace({ action: 'vehicle.paper_removed', userId, subject: { type: 'vehicle', id: vehicleId }, facts: { kind: gone.kind } })
  await syncFleetProducts({ ownerId: org.id, userId, reason: 'cars changed' })
}

// ---- Photos: drawn again by the server, as every photo is (D324)

/** 404 before the bytes are read: nothing is taken in for a car that isn't theirs */
export const vehicleThere = async (org: Org, vehicleId: string) => { await theirs(getAdminDB(), org.id, vehicleId) }

export async function addVehiclePhoto(org: Org, vehicleId: string, bytes: Uint8Array, userId: string) {
  const db = getAdminDB()
  const { mostPhotos } = await rulesNow(FLEET_RULES)
  const full = () => fail(409, `A car has ${mostPhotos} photos at most. Take one off first.`)
  if ((await theirs(db, org.id, vehicleId)).photoIds.length >= mostPhotos) throw full()
  const drawn = await drawGuestPhoto(bytes, OWN_PHOTO_WIDTHS, LISTING_PHOTO_LEAST_WIDTH, LISTING_PHOTO_WORDS)
  const id = uuidv7()
  await storeGuestPhoto(id, drawn)
  try {
    await db.transaction(async (tx) => {
      const v = await theirs(tx, org.id, vehicleId, true)
      if (v.photoIds.length >= mostPhotos) throw full()
      await tx.update(vehicle).set({ photoIds: [...v.photoIds, id] }).where(eq(vehicle.id, vehicleId))
    })
  }
  catch (e) {
    await destroyGuestPhoto(id, OWN_PHOTO_WIDTHS).catch(() => {})
    throw e
  }
  await trace({ action: 'vehicle.photo_added', userId, subject: { type: 'vehicle', id: vehicleId }, facts: { photo: id } })
  return { id }
}

export async function removeVehiclePhoto(org: Org, vehicleId: string, photoId: string, userId: string) {
  await getAdminDB().transaction(async (tx) => {
    const v = await theirs(tx, org.id, vehicleId, true)
    if (!v.photoIds.includes(photoId)) throw fail(404, 'That photo isn\'t there')
    await tx.update(vehicle).set({ photoIds: v.photoIds.filter(p => p !== photoId) }).where(eq(vehicle.id, vehicleId))
    // Inside, so a store that refuses leaves the photo on the car to be taken off again
    await destroyGuestPhoto(photoId, OWN_PHOTO_WIDTHS)
  })
  await trace({ action: 'vehicle.photo_removed', userId, subject: { type: 'vehicle', id: vehicleId }, facts: { photo: photoId } })
}

/** Is this a photo of one of this owner's cars */
export async function isVehiclePhoto(orgId: string, photoId: string): Promise<boolean> {
  const [v] = await getAdminDB().select({ id: vehicle.id }).from(vehicle).where(and(eq(vehicle.organizationId, orgId), sql`${photoId}::uuid = any(${vehicle.photoIds})`)).limit(1)
  return !!v
}

// ---- 82Brands' yes

/** One email an hour about one owner, however many cars it adds: the page lists them all */
async function tellUs(org: Org) {
  // An applicant's cars are read with its application, which says so by itself when it is sent
  if (!takenOn(org)) return
  if (!allowRequest(`fleet-told:${org.id}`, 1, 3_600_000)) return
  await emailAboutOrg(attentionRecipients(), `${org.name}: cars to check`, [`${org.name} has sent something about its cars for you to look at.`, '', 'Open System, Cars for hire:', '{base}/admin/82brands/system/fleet'], { orgId: org.id, action: 'vehicle.platform_told' })
}

/** What waits for 82Brands, the owner that has waited longest first: cars never looked at, changes asked for, papers to check */
export async function fleetWaiting() {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select v.organization_id as org, min(least(case when v.cleared_at is null and v.price is not null then v.created_at end, v.asked_at, p.since)) as since
    from vehicle v join organization o on o.id = v.organization_id and (o.is_host or o.is_partner)
    left join lateral (select min(p.created_at) as since from vehicle_paper p where p.vehicle_id = v.id and p.checked_at is null and p.refused_at is null and p.archived_at is null) p on true
    where v.retired_at is null and ((v.cleared_at is null and v.price is not null) or v.asked_at is not null or p.since is not null)
    group by 1 order by 2 limit 50`)).rows as { org: string, since: string | Date }[]
  const today = ghanaToday()
  return await Promise.all(rows.map(async (r) => {
    const [org] = await db.select().from(organization).where(eq(organization.id, r.org)).limit(1)
    const [[cars, papers], s] = await Promise.all([rowsOf(r.org), fleetSettings(org!)])
    return {
      id: org!.id, name: org!.name, slug: org!.slug, since: new Date(r.since).toISOString(), types: s.types, dayFuel: s.rules.dayFuel,
      cars: cars.map(v => carView(v, papers, s.needs, today)).filter(c => (!c.cleared && c.price) || c.asked || c.papers.some(p => p.state === 'waiting'))
    }
  }))
}

/**
 * 82Brands' answer about cars of one owner, each as it was read (`seenAt`). A
 * yes to a car never looked at lets it go once its papers are checked; to a
 * change, it is what guests see from now on, kept with a reason (D326).
 */
export async function answerVehicles(a: { cars: { id: string, seenAt: string }[], yes: boolean, note?: string, reason?: string }, userId: string) {
  const said = (a.yes ? a.reason : a.note)?.trim() ?? ''
  const out = await getAdminDB().transaction(async (tx) => {
    const done: { row: VehicleRow, was: 'new' | 'change' }[] = []
    // In id order: two answers that overlap never wait for each other in a circle
    for (const c of [...a.cars].sort((x, y) => x.id.localeCompare(y.id))) {
      const [v] = await tx.select().from(vehicle).where(and(eq(vehicle.id, c.id), isNull(vehicle.retiredAt))).for('update').limit(1)
      if (!v) throw fail(404, 'One of these cars is no longer on its owner\'s list. Reload the page.')
      if (done.length && done[0]!.row.organizationId !== v.organizationId) throw fail(400, 'Answer one owner at a time')
      if (v.updatedAt.toISOString() !== new Date(c.seenAt).toISOString()) throw fail(409, 'One of these cars changed since you opened the page. Reload it and read them again.')
      if (v.clearedAt && !v.asked) throw fail(409, 'One of these cars is waiting for nothing. Reload the page.')
      if (!v.clearedAt && !v.price) throw fail(409, 'A car with no price can\'t be said yes to')
      if (!a.yes && !v.asked) throw fail(400, 'A new car isn\'t turned down here: send its papers back, or ring its owner')
      if (!a.yes && !said) throw fail(400, 'Say why, in words its owner will read')
      if (a.yes && v.asked && said.length < 3) throw fail(400, 'Say why what guests pay changes, in a few words (up to 300 characters).')
      const now = new Date()
      if (a.yes) {
        const next = v.asked ?? soldAs(v)
        await keepSold(tx, v.id, v.asked ? soldAs(v) : null, next, said || 'First yes', userId)
        await tx.update(vehicle).set({ ...next, clearedAt: v.clearedAt ?? now, clearedBy: userId, asked: null, askedAt: null, askedNote: null }).where(eq(vehicle.id, v.id))
      }
      else await tx.update(vehicle).set({ asked: null, askedAt: null, askedNote: said }).where(eq(vehicle.id, v.id))
      done.push({ row: v, was: v.asked ? 'change' : 'new' })
    }
    return done
  })
  for (const d of out) await trace({ action: a.yes ? 'vehicle.accepted' : 'vehicle.declined', userId, subject: { type: 'vehicle', id: d.row.id }, facts: { kind: d.was }, words: { reason: said || null } })
  const ownerId = out[0]!.row.organizationId
  await syncFleetProducts({ ownerId, userId, reason: 'cars changed' })
  await tellOwner(ownerId, a.yes ? 'We\'ve said yes' : 'We can\'t take that change', a.yes
    ? [out.length === 1 ? 'We\'ve said yes to what you sent about your car.' : `We've said yes to ${out.length} of your cars.`, 'A car can go once its papers are checked and in date.']
    : ['We haven\'t taken the change you asked for, so guests see what they saw before.', '', 'Our note:', said])
  return { ok: true, answered: out.length }
}

/** A paper looked at: it counts from now, with the last day read from it, or goes back with why */
export async function answerCarPaper(paperId: string, a: ({ ok: true, expiresOn: string } | { ok: false, note: string }) & { plate: string }, userId: string) {
  const problem = a.ok ? paperDayProblem(a.expiresOn, ghanaToday()) : a.note.trim() ? null : 'Say what is wrong with it, in words its owner will read'
  if (problem) throw fail(400, problem)
  const now = new Date()
  const p = await getAdminDB().transaction(async (tx) => {
    const [of] = await tx.select({ vehicleId: vehiclePaper.vehicleId }).from(vehiclePaper).where(eq(vehiclePaper.id, paperId)).limit(1)
    // The car first, as a change to it does: a plate can't change under the yes
    const [v] = of ? await tx.select({ key: vehicle.plateKey }).from(vehicle).where(eq(vehicle.id, of.vehicleId)).for('update').limit(1) : []
    if (v && v.key !== plateKey(a.plate)) throw fail(409, 'This car has a new plate since you opened the page. Reload it and read the paper again.')
    const [done] = await tx.update(vehiclePaper)
      .set(a.ok ? { checkedAt: now, checkedBy: userId, expiresOn: a.expiresOn } : { refusedAt: now, refusedNote: a.note.trim().slice(0, 300), checkedBy: userId })
      .where(and(eq(vehiclePaper.id, paperId), isNull(vehiclePaper.checkedAt), isNull(vehiclePaper.refusedAt), isNull(vehiclePaper.archivedAt))).returning()
    return done
  })
  if (!p) throw fail(409, 'That paper isn\'t waiting any more. Reload the page.')
  await trace({ action: a.ok ? 'vehicle.paper_checked' : 'vehicle.paper_refused', userId, subject: { type: 'vehicle', id: p.vehicleId }, facts: { kind: p.kind, expiresOn: p.expiresOn }, words: { reason: a.ok ? null : a.note } })
  await syncFleetProducts({ ownerId: p.organizationId, userId, reason: 'cars changed' })
  if (!a.ok) await tellOwner(p.organizationId, 'A paper needs another look', [`We couldn't take the ${CAR_PAPERS[p.kind as CarPaperKind]?.label ?? 'paper'} you sent for one of your cars. It can't go until we have a good one.`, '', 'Our note:', a.note.trim()])
  return { ok: true }
}

/** No plate in an email: it says which page, and the page says which car */
async function tellOwner(orgId: string, subject: string, lines: string[]) {
  const [org] = await getAdminDB().select({ slug: organization.slug }).from(organization).where(eq(organization.id, orgId)).limit(1)
  await emailAboutOrg(await ownersAndAdmins(orgId), subject, [...lines, '', 'Your cars:', `{base}/admin/${org?.slug}/cars`], { orgId, action: 'vehicle.owner_told' })
}

/** The file of a paper, for 82Brands to read: an owner opens its own in Files */
export async function carPaperFile(paperId: string) {
  const [row] = await getAdminDB().select({ organizationId: vehiclePaper.organizationId, fileId: vehiclePaper.fileId }).from(vehiclePaper).where(eq(vehiclePaper.id, paperId)).limit(1)
  if (!row) throw fail(404, 'Paper not found')
  return row
}

// ---- Somebody applying to hire their cars out (#1120, D530)

/** How far their list has come: what the application still asks for, and how many papers are in */
export async function applicantCars(orgId: string, db?: Pick<Tx, 'select'>) {
  const rules = await rulesNow(FLEET_RULES)
  const [cars, papers] = await rowsOf(orgId, db)
  const needed = carNeeds(rules).papers
  const has = (v: VehicleRow, kind: CarPaperKind) => papers.some(p => p.vehicleId === v.id && p.kind === kind && !p.archivedAt && !p.refusedAt && p.expiresOn >= ghanaToday())
  return { open: rules.ownersApply === 'yes', most: Math.min(rules.mostCars, rules.applicantCars), count: cars.length, unpriced: cars.filter(v => !v.price).length, papersIn: cars.reduce((n, v) => n + needed.filter(k => has(v, k)).length, 0), papersNeeded: cars.length * needed.length }
}

/** Their cars as 82Brands reads them beside the application: everything one yes covers, on one screen */
export async function applicantFleet(org: Pick<Org, 'id' | 'placeCountry'>) {
  const [[cars, papers], s] = await Promise.all([rowsOf(org.id), fleetSettings(org)])
  return { types: s.types, dayFuel: s.rules.dayFuel, cars: cars.map(v => carView(v, papers, s.needs, ghanaToday())) }
}

/**
 * 82Brands' yes to the owner is its yes to the cars read with them, each as
 * it was read (409 when one changed or came since). In the approval's own
 * transaction. Papers still have to be checked before any of them goes.
 */
export async function clearApplicantCars(tx: Tx, orgId: string, read: { id: string, seenAt: string }[], by: string) {
  const cars = await tx.select().from(vehicle).where(and(eq(vehicle.organizationId, orgId), isNull(vehicle.retiredAt))).orderBy(asc(vehicle.id)).for('update')
  if (!cars.length) throw fail(409, 'They have no cars on their list')
  if (cars.length !== read.length || cars.some(v => !read.some(r => r.id === v.id && new Date(r.seenAt).toISOString() === v.updatedAt.toISOString()))) throw fail(409, 'Their cars changed since you opened the page. Reload it and read them again.')
  if (cars.some(v => !v.price)) throw fail(409, 'One of their cars has no price')
  const now = new Date()
  for (const v of cars) {
    await keepSold(tx, v.id, null, soldAs(v), 'First yes', by)
    await tx.update(vehicle).set({ clearedAt: now, clearedBy: by }).where(eq(vehicle.id, v.id))
  }
  return cars.length
}
