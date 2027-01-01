import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { booking, bookingLine, dutyCall, dutyPerson, organization, theme, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { liveEvents, liveStops } from '../../../booking/server/utils/liveTrip'
import { fieldReportsOn } from '../../../field/server/utils/fieldReports'
import { leftForMany } from '../../../booking/server/utils/owed'
import { clock, firstName, latest, statusLabel } from '../../../booking/shared/utils/liveDay'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import { boardOrder, type Board, type BoardCall, type BoardStop, type BoardTrip } from '../../shared/utils/tripBoard'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'
import { accraDay, accraMinute, dayStops, STAYING } from './dayStops'
import { incidentLines, placesOf } from './incidents'
import { runbookNow } from './runbookStore'
import { stillNeeded } from './dutyCalls'
import { onDuty } from './dutyRoster'
import { driversOf } from './driverRead'
import { clockOf } from '../../shared/utils/rideCar'
import { tellTimes, withTheGuest } from './tripDrivers'

/**
 * Today's and tomorrow's trips for whoever is on duty (#1112, D474), across
 * every host: each stop with its partner's answer, its driver, its weather and
 * whoever is being called about it, and what is left to pay. The guest is a
 * first name; a number is a look of its own, written down (`tripContact()`).
 */
/** A call stays on the board this long: yesterday's about today, and today's */
const CALL_SHOWN_DAYS = 2
const shownCalls = async (userId: string): Promise<Array<BoardCall & { subject: string }>> => {
  const rows = await getAdminDB().select({ c: dutyCall, by: userTable.name }).from(dutyCall).leftJoin(userTable, eq(userTable.id, dutyCall.takenBy))
    .where(and(inArray(dutyCall.status, ['calling', 'taken', 'nobody']), sql`${dutyCall.createdAt} > now() - make_interval(days => ${CALL_SHOWN_DAYS})`)).orderBy(dutyCall.createdAt)
  // Sorted since: the calls stop by themselves when the next is due, and the board needn't wait for that
  const still = await Promise.all(rows.map(({ c }) => c.status === 'taken' || stillNeeded(c)))
  return rows.filter((_, i) => still[i]).map(({ c, by }) => ({ id: c.id, subject: c.subject, title: c.title, status: c.status as BoardCall['status'], by: c.takenBy === userId ? 'You' : by ?? (c.status === 'taken' ? 'Someone' : null), calls: c.step, since: c.createdAt.toISOString(), incident: c.kind === 'incident' ? c.subject.split(':')[1]! : null, field: c.kind === 'field_report' || c.kind === 'check_out' }))
}

export async function tripDayBoard(userId: string, now = new Date()): Promise<Board> {
  const db = getAdminDB()
  const today = accraDay(now)
  const tomorrow = addDays(today, 1)
  // Yesterday's too: a trip that runs past midnight can still go wrong
  const yesterday = addDays(today, -1)
  const lines = await dayStops(sql`(l.on_date between ${yesterday}::date and ${tomorrow}::date or ${STAYING(today)}) and l.status not in ('cancelled', 'declined') and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed')`)
  const ids = [...new Set(lines.map(l => l.bookingId))]
  const lineIds = lines.map(l => l.lineId)
  const [{ handMinutes, numberDays, hospitalKm }, { by: detailsBy }, people, calls, anyone, incidents, { minutes: within }, { content: emergency }, field] = await Promise.all([
    rulesNow(TRIP_DAY_RULES), ruleLimits('R27'), onDuty(today), shownCalls(userId), db.$count(dutyPerson, isNull(dutyPerson.endedAt)), incidentLines(0), ruleLimits('R28'), runbookNow('emergency'), fieldReportsOn()
  ])
  const out: Board = { today, tomorrow, minute: accraMinute(now), trips: { yesterday: [], today: [], tomorrow: [] }, onDuty: people.map(p => p.name), calls: calls.filter(c => c.status !== 'taken').map(({ subject: _, ...c }) => c), roster: anyone > 0, handMinutes, detailsBy: Number(detailsBy), incidents: incidents.filter(i => !i.closedAt), within: Number(within), emergency, numberDays, hospitalKm, field }
  if (!ids.length) return out
  const [places, rows, weather, drivers, asked] = await Promise.all([
    placesOf([...new Set(lines.map(l => l.productId).filter(p => p != null))]),
    db.select({ b: booking, host: organization.name, hostSlug: sql<string>`${organization.slug}`, occasion: theme.name }).from(booking).innerJoin(organization, eq(organization.id, booking.organizationId)).leftJoin(theme, eq(theme.id, booking.themeId)).where(inArray(booking.id, ids)),
    db.select({ id: bookingLine.id, weather: bookingLine.weather }).from(bookingLine).where(inArray(bookingLine.id, lineIds)),
    driversOf(lineIds),
    db.execute(sql`select line_id, max(created_at) as at from message_log where kind in ('partner_chase', 'driver_ask') and subject not like '%:host:%' and line_id in (${sql.join(lineIds.map(i => sql`${i}::uuid`), sql`, `)}) group by line_id`)
  ])
  const tells = await tellTimes(lines.filter(l => l.transfer))
  const left = await leftForMany(db, rows.map(r => r.b))
  const askedAt = new Map((asked.rows as Array<{ line_id: string, at: string | Date }>).map(r => [r.line_id, new Date(r.at).toISOString()]))
  for (const { b, host, hostSlug, occasion } of rows) {
    const [plan, events] = await Promise.all([liveStops({ id: b.id, onDate: b.onDate, nights: b.nights, organizationId: b.organizationId }), liveEvents(b.id)])
    for (const day of [yesterday, today, tomorrow]) {
      const here = (l: typeof lines[number]) => l.until && l.onDate < today && l.until >= today
      const stops = lines.filter(l => l.bookingId === b.id && (here(l) ? day === today : l.onDate === day)).map((l): BoardStop => {
        const at = plan.find(p => p.lineId === l.lineId)
        const w = weather.find(x => x.id === l.lineId)?.weather
        const d = drivers.find(x => x.bookingLineId === l.lineId)
        const tap = latest(events, l.lineId)
        const said = statusLabel(tap?.kind, tap?.minutes)
        const call = calls.findLast(c => c.subject === `stop:${l.lineId}`)
        return {
          lineId: l.lineId, label: l.label, date: day, staying: here(l) ? l.until : null, time: here(l) ? '' : at?.time || l.startTime, place: at?.place ?? null, runBy: l.runBy, own: l.own, phone: l.phone,
          answer: l.status === 'requested' ? 'waiting' : l.status === 'to_price' ? 'to_price' : 'yes', dueAt: l.status === 'requested' ? l.dueAt : null,
          transfer: l.transfer, driver: d ? { name: d.name, phone: d.phone, car: d.car, version: d.version, withGuest: withTheGuest(d, l.onDate), goesAt: now.getTime() < tells.get(l.lineId)! ? clockOf(tells.get(l.lineId)!) : null, byHand: d.toldByHand } : null,
          weather: w ? { rainMm: w.rainMm, windKmh: w.windKmh, tempC: w.tempC, over: w.over, checkedAt: w.checkedAt } : null,
          tapped: said && tap ? `${said} ${clock(tap.at)}` : null,
          at: l.productId ? places.get(l.productId) ?? null : null, call: call ? (({ subject: _, ...c }) => c)(call) : null, askedAt: askedAt.get(l.lineId) ?? null
        }
      }).sort((x, y) => x.time.localeCompare(y.time))
      if (!stops.length) continue
      const trip: BoardTrip = {
        code: b.code, host, hostSlug, occasion: occasion ?? 'A day', guests: b.guests, date: b.onDate, days: (b.nights ?? 0) + 1, over: day === yesterday,
        lead: b.forgottenAt ? 'Forgotten guest' : firstName(b.contactName), surprise: lines.some(l => l.bookingId === b.id && l.surprise), calm: isQuiet(b.themeSlug),
        leftPesewas: left.get(b.id)?.leftPesewas ?? 0, onCredit: !!b.onCreditAt, trouble: out.incidents.some(i => i.code === b.code), stops
      }
      out.trips[day === today ? 'today' : day === tomorrow ? 'tomorrow' : 'yesterday'].push(trip)
    }
  }
  out.trips = { yesterday: boardOrder(out.trips.yesterday), today: boardOrder(out.trips.today), tomorrow: boardOrder(out.trips.tomorrow) }
  return out
}

/** The guest's name and number, to ring them from the day before their trip to the day after, or while something that went wrong on it is open, cancelled or not. The look is written down by its address (`looks.ts`) */
export async function tripContact(code: string, now = new Date()): Promise<{ name: string, phone: string | null, email: string | null }> {
  const lines = await dayStops(sql`b.code = ${code} and (exists (select 1 from trip_incident i where i.booking_id = b.id and i.closed_at is null) or l.status not in ('cancelled', 'declined') and (l.on_date between ${addDays(accraDay(now), -1)}::date and ${addDays(accraDay(now), 1)}::date or ${STAYING(addDays(accraDay(now), -1), accraDay(now))})) and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed', 'cancelled', 'refunded')`)
  if (!lines.length) throw createError({ statusCode: 404, statusMessage: 'No trip with that code now' })
  const [b] = await getAdminDB().select().from(booking).where(eq(booking.id, lines[0]!.bookingId)).limit(1)
  if (!b || b.forgottenAt) throw createError({ statusCode: 410, statusMessage: 'This guest asked to be forgotten, so there is no number.' })
  return { name: b.contactName, phone: b.contactPhone, email: b.contactEmail }
}
