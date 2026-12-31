import { desc, eq, and, sql } from 'drizzle-orm'
import { runbookVersion, user as userTable, type RUNBOOK_KINDS } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { platformOrg } from '../../../field/server/utils/scoutAccess'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { emergencyProblem, FIRST_EMERGENCY, FIRST_RUNBOOKS, INCIDENT_KINDS, runbookProblem, TROUBLE_WORDS, type Emergency, type IncidentKind, type Runbook } from '../../shared/utils/runbooks'

/**
 * The runbooks as they stand and as they were (#1113, D476). An edit is a new
 * row and nothing is changed or deleted, so the history is the table. With no
 * row for a kind, the first version in code counts, as version 0.
 */
export type RunbookKind = typeof RUNBOOK_KINDS[number]
export const isIncidentKind = (k: string): k is IncidentKind => (INCIDENT_KINDS as readonly string[]).includes(k)
export const isRunbookKind = (k: string): k is RunbookKind => k === 'emergency' || isIncidentKind(k)
type Content<K extends RunbookKind> = K extends 'emergency' ? Emergency : Runbook
const first = <K extends RunbookKind>(kind: K) => (kind === 'emergency' ? FIRST_EMERGENCY : FIRST_RUNBOOKS[kind as IncidentKind]) as Content<K>
const problem = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

export async function runbookNow<K extends RunbookKind>(kind: K): Promise<{ version: number, content: Content<K> }> {
  const { id: org } = await platformOrg()
  const [r] = await getAdminDB().select().from(runbookVersion).where(and(eq(runbookVersion.organizationId, org), eq(runbookVersion.kind, kind))).orderBy(desc(runbookVersion.version)).limit(1)
  return r ? { version: r.version, content: r.content as Content<K> } : { version: 0, content: first(kind) }
}

export interface VersionLine { version: number, content: Runbook | Emergency, reason: string, by: string | null, at: string | null }
/** Every version, the newest first, down to the one it began with */
export async function runbookHistory(kind: RunbookKind): Promise<VersionLine[]> {
  const { id: org } = await platformOrg()
  const rows = await getAdminDB().select({ v: runbookVersion, by: userTable.name }).from(runbookVersion).leftJoin(userTable, eq(userTable.id, runbookVersion.madeBy)).where(and(eq(runbookVersion.organizationId, org), eq(runbookVersion.kind, kind))).orderBy(desc(runbookVersion.version))
  return [...rows.map(({ v, by }) => ({ version: v.version, content: v.content as Runbook | Emergency, reason: v.reason, by: by ?? 'Someone who has left', at: v.createdAt.toISOString() })), { version: 0, content: first(kind), reason: 'As it began', by: null, at: null }]
}

/**
 * Runbooks changed since a moment and still so: what a corrective action may
 * name as the lasting thing (#1267). One put back as it was didn't last.
 */
export async function runbookChanges(since: Date): Promise<Array<{ ref: string, says: string, at: string }>> {
  const { id: org } = await platformOrg()
  const rows = await getAdminDB().select().from(runbookVersion).where(eq(runbookVersion.organizationId, org)).orderBy(desc(runbookVersion.version))
  const steps = (c: unknown) => ((c as Runbook).steps ?? []).map(s => s.text)
  return [...new Set(rows.map(r => r.kind))].flatMap((kind) => {
    const mine = rows.filter(r => r.kind === kind)
    const [now, was] = [mine[0]!, mine.find(r => r.createdAt < since)?.content ?? first(kind)]
    if (now.createdAt < since || JSON.stringify(now.content) === JSON.stringify(was)) return []
    const added = kind === 'emergency' ? null : steps(now.content).find(t => !steps(was).includes(t))
    return [{ ref: now.id, at: now.createdAt.toISOString(), says: `${kind === 'emergency' ? 'Emergency numbers' : TROUBLE_WORDS[kind as IncidentKind].label}, version ${now.version}${added ? `: ${added}` : ''}`.slice(0, 300) }]
  })
}

/** A number as it is dialled: a short one as it is, any other as +233… */
const dialled = (n: string) => {
  const bare = n.replace(/[\s()-]/g, '')
  return /^\d{3,5}$/.test(bare) ? bare : normalisePhone(n) ?? bare
}
const tidyEmergency = (e: Emergency): Emergency => ({
  numbers: e.numbers.map(n => ({ name: n.name.trim(), number: dialled(n.number), rungOn: n.rungOn })),
  hospitals: e.hospitals.map(h => ({ name: h.name.trim(), address: h.address.trim(), lat: h.lat, lng: h.lng, number: h.number?.trim() ? dialled(h.number) : null, rungOn: h.number?.trim() ? h.rungOn : null }))
})

/** Saves the next version. 409 when somebody saved one since the page was opened */
export async function saveRunbook(kind: RunbookKind, content: Runbook | Emergency, o: { reason: string, basedOn: number, by: string, today: string }): Promise<number> {
  const reason = o.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw problem(400, 'Say why, in a few words (up to 300 characters).')
  let kept: Runbook | Emergency
  if (kind === 'emergency') {
    kept = tidyEmergency(content as Emergency)
    const wrong = emergencyProblem(kept) ?? ([...kept.numbers, ...kept.hospitals].some(x => x.rungOn && x.rungOn > o.today) ? 'A number can\'t have been rung on a day that hasn\'t come.' : null)
    if (wrong) throw problem(422, wrong)
  }
  else {
    const b = content as Runbook
    kept = { steps: b.steps.map(s => ({ id: s.id, text: s.text.replace(/\s+/g, ' ').trim(), opens: s.opens })), message: b.message.trim() }
    const wrong = runbookProblem(kept)
    if (wrong) throw problem(422, wrong)
  }
  const { id: org } = await platformOrg()
  return getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`runbook:${kind}`}))`)
    const [now] = await tx.select({ version: runbookVersion.version }).from(runbookVersion).where(and(eq(runbookVersion.organizationId, org), eq(runbookVersion.kind, kind))).orderBy(desc(runbookVersion.version)).limit(1)
    if ((now?.version ?? 0) !== o.basedOn) throw problem(409, 'Someone changed this since you opened it. Open it again to see their change.')
    const version = o.basedOn + 1
    await tx.insert(runbookVersion).values({ organizationId: org, kind, version, content: kept, reason, madeBy: o.by })
    await trace({ action: 'incident.runbook_changed', level: 'platform', userId: o.by, subject: { type: 'runbook', id: kind }, facts: { version }, words: { reason } }, tx)
    return version
  })
}
