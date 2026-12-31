import { eq } from 'drizzle-orm'
import { tripIncident } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { shortDay } from '../../../booking/shared/utils/partnerPortal'
import { TROUBLE_WORDS, type IncidentKind } from '../../shared/utils/runbooks'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'
import { endCalls, startCall } from './dutyCalls'

/** Calling whoever is on duty about an incident nobody has taken (R28, #1113): 82Brands' own people, by the stop and the booking's code, never a guest */
export type Incident = typeof tripIncident.$inferSelect
export const incidentRow = async (id: string): Promise<Incident | null> => (await getAdminDB().select().from(tripIncident).where(eq(tripIncident.id, id)).limit(1))[0] ?? null
const when = (i: Incident) => `${shortDay(i.onDate)}${i.startTime ? `, ${i.startTime}` : ''}`
export const incidentUnanswered = async (id: string) => {
  const i = await incidentRow(id)
  return !!i && !i.answeredAt && !i.closedAt
}
export async function incidentName(id: string): Promise<string> {
  const i = await incidentRow(id)
  if (!i) throw createError({ statusCode: 404, statusMessage: 'That incident isn\'t here any more.' })
  return `${TROUBLE_WORDS[i.kind as IncidentKind].label}, ${i.stop}, ${when(i)} (${i.bookingCode})`
}
export async function incidentCallReady(id: string): Promise<{ will: string, nothing?: string }> {
  if (!await incidentUnanswered(id)) return { will: '', nothing: 'Somebody has it.' }
  const { callMinutes, callRounds } = await rulesNow(TRIP_DAY_RULES)
  return { will: `Whoever is on duty is called by WhatsApp or text, the next person after ${callMinutes} minutes, everyone ${callRounds} times, until somebody has it.` }
}
export async function callAboutIncident(id: string, runId?: string): Promise<string> {
  const i = await incidentRow(id)
  if (!i || i.answeredAt || i.closedAt) return 'Somebody has it.'
  const r = await startCall({
    kind: 'incident', subject: `incident:${id}`, bookingId: i.bookingId, runId,
    title: `${TROUBLE_WORDS[i.kind as IncidentKind].label}: ${i.stop}`.slice(0, 120),
    what: `${i.bookingCode}, ${when(i)}. Reported at ${i.toldAt.toISOString().slice(11, 16)}.`
  })
  return r.started ? 'Whoever is on duty is being called.' : 'Whoever is on duty was called about it already.'
}
export const stopCallingAboutIncident = (id: string) => endCalls(`incident:${id}`, 'incident')
