import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { gate } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { bookingByLink } from '../../../booking/server/utils/bookingByLink'
import type { GateView } from '../../shared/utils/gate'
import { GATE_RULES } from '../../shared/utils/gateRules'
import { gateView } from './gates'
import { ridesToPin } from './guestGate'

/** One ride the guest is fetched for, as their page has it: no ids but the line's, which their token already reaches */
export interface RideGate { line: string, label: string, onDate: string, endsAt: string, gate: GateView | null }

const own = async (event: H3Event, token: unknown) => {
  if (!allowRequest(`gate-booking:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  return await ridesToPin(await bookingByLink(event, token))
}
export async function theirRide(event: H3Event, token: unknown, line: string) {
  const ride = (await own(event, token)).find(r => r.lineId === line)
  if (!ride) throw createError({ statusCode: 404, statusMessage: 'That ride isn\'t on this trip, or it is over.' })
  return ride
}
export async function answerRides(event: H3Event, token: unknown): Promise<{ rides: RideGate[], sureMetres: number }> {
  const rides = await own(event, token)
  const rules = await rulesNow(GATE_RULES)
  setHeader(event, 'cache-control', 'private, no-store')
  return {
    sureMetres: rules.sureMetres,
    rides: await Promise.all(rides.map(async (r) => {
      const [row] = r.gateId ? await getAdminDB().select().from(gate).where(eq(gate.id, r.gateId)).limit(1) : []
      return { line: r.lineId, label: r.label, onDate: r.onDate, endsAt: r.endsAt.toISOString(), gate: row ? gateView(row, { name: null, open: false, rules }) : null }
    }))
  }
}
