/**
 * What a desk may read (#1092, D497, D498). Each asks the function the back
 * office's own page asks and names every field it passes on, so a column added
 * there never reaches a desk by itself. Nobody's name, number or email is one
 * of them, nor anything somebody typed about a person: a lead's contact, next
 * step and notes, an entry's contact, rates, pin and notes. This file changes
 * nothing (`ops.test.ts`).
 */
import { and, asc, eq } from 'drizzle-orm'
import { corporateAccount, opsDraft, organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { atlasOffice } from '../../../field/server/utils/atlas'
import { AI_DESK_KEEPS, AI_DESKS, type AiDeskId } from '../../../concierge/shared/utils/aiDesks'
import { waitingTasks } from '../../../concierge/server/utils/deskTasks'
import { asksForDesks } from '../../../field/server/utils/atlasDiscovery'
import { listLeads } from '../../../pipeline/server/utils/leads'
import { latestMeasures } from '../../../rules/server/measures/series'
import { controlRoomWeek } from '../../../rules/server/utils/controlRoom'
import { theRulebook } from '../../../rules/server/utils/rulebook'
import type { OpsArgs } from './args'

export interface OpsAsk { desk: AiDeskId, tokenId: string, /** The most rows an answer may have */ rows: number }
const some = <T>(all: T[], ask: OpsAsk, limit?: number) => ({ inAll: all.length, rows: all.slice(0, Math.min(limit ?? ask.rows, ask.rows)) })

export async function readRules(a: OpsArgs<'read_rules'>) {
  const { rules, areas, states, levels } = await theRulebook()
  return {
    areas, states, levels,
    rules: rules.filter(r => !a.rule || r.id === a.rule).map(r => ({ id: r.id, area: r.area, name: r.name, measures: r.measures, checked: r.checked, limits: r.limits, kept: r.kept.map(k => ({ label: k.label, value: k.value })), response: r.response, levels: r.levels, block: r.block, state: r.state, notSet: r.notSet }))
  }
}

/** Parts that are one business's own: what a company owes, what a partner's guests got back (`namesOf()`) */
const BUSINESS: Record<string, string> = { company: 'A company', used: 'A company', partner: 'A partner' }
/** The name of every business on the site, out of words that are given: the longest first, so none is left half said */
async function businessesOut() {
  const db = getAdminDB()
  const [orgs, companies] = await Promise.all([db.select({ name: organization.name }).from(organization).where(eq(organization.isPlatform, false)), db.select({ name: corporateAccount.name }).from(corporateAccount)])
  const names = [...new Set([...orgs, ...companies].map(x => x.name.trim()).filter(n => n.length > 1))].sort((x, y) => y.length - x.length)
  return (s: string | null) => names.reduce<string | null>((t, n) => t?.replaceAll(n, 'A business') ?? null, s)
}

export async function readMeasures(a: OpsArgs<'read_measures'>) {
  const kind = (part: string) => part.split(':')[0]!
  return { measures: (await latestMeasures()).filter(m => !a.rule || m.rule === a.rule).map(m => ({ rule: m.rule, measure: m.measure, day: m.day, parts: m.parts.map(p => ({ part: BUSINESS[kind(p.part)] ? kind(p.part) : p.part, name: BUSINESS[kind(p.part)] ?? p.name, value: p.value, unit: p.unit, why: p.why, words: p.words })) })) }
}

export async function readStatuses(a: OpsArgs<'read_statuses'>) {
  const [w, out] = await Promise.all([controlRoomWeek(a.day), businessesOut()])
  // A risk is in words somebody typed (R38, D447)
  const label = (id: string, s: string) => id === 'R38' ? 'A risk' : out(s)
  return {
    from: w.from, to: w.to, counts: w.counts, before: w.before,
    rules: w.rules.map(r => ({ id: r.id, name: r.name, state: r.state, was: r.was, changed: r.changed, says: r.says && { label: label(r.id, r.says.label), value: out(r.says.value), limit: out(r.says.limit), why: out(r.says.why) }, day: r.day, partly: r.partly ?? false }))
  }
}

export async function readPipeline(a: OpsArgs<'read_pipeline'>, ask: OpsAsk) {
  const { leads } = await listLeads()
  const { inAll, rows } = some(leads.filter(l => (!a.stage || l.stage === a.stage) && (!a.kind || l.kind === a.kind)), ask, a.limit)
  return {
    inAll,
    // An organiser is a person, so theirs isn't given (D239)
    leads: rows.map(l => ({ id: l.id, kind: l.kind, name: l.kind === 'organiser' ? 'An organiser' : l.name, stage: l.stage, stageSince: l.stageAt.slice(0, 10), valuePesewas: l.valuePesewas, nextOn: l.nextOn, hasNextStep: !!l.nextStep, hasOwner: !!l.ownerId, addedOn: l.createdAt.slice(0, 10) }))
  }
}

export async function readAtlas(a: OpsArgs<'read_atlas'>, ask: OpsAsk) {
  const o = await atlasOffice()
  const words = (a.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const same = (x: string | null, y: string) => (x ?? '').toLowerCase() === y.trim().toLowerCase()
  const { inAll, rows } = some(o.entries.filter(e => (!a.kind || e.category === a.kind) && (!a.stage || e.stage === a.stage) && (!a.area || same(e.area, a.area)) && words.every(w => e.name.toLowerCase().includes(w))), ask, a.limit)
  return {
    kinds: o.categories.filter(c => !c.retired).map(c => ({ key: c.key, name: c.name })),
    areas: o.areas.filter(x => x.open).map(x => x.name),
    // What each open area has too little of, against R23
    needs: o.coverage.rows.flatMap(r => r.cells.filter(c => c.gap).map(c => ({ area: r.area, kind: c.category, located: c.located, bookable: c.bookable, heardOf: c.heard, tooFew: c.gap }))),
    inAll,
    entries: rows.map(e => ({ id: e.id, name: e.name, kind: e.category, stage: e.stage, area: e.area, source: e.source, off: e.off, next: e.next, addedOn: e.addedOn }))
  }
}

/** What guests want that we don't sell (#1111, D500) */
export const readAsks = (_a: OpsArgs<'read_asks'>) => asksForDesks()

export async function readTasks(_a: OpsArgs<'read_tasks'>, ask: OpsAsk) {
  const [tasks, drafts] = await Promise.all([
    waitingTasks(ask.desk),
    getAdminDB().select({ id: opsDraft.id, kind: opsDraft.kind, title: opsDraft.title, createdAt: opsDraft.createdAt }).from(opsDraft).where(and(eq(opsDraft.desk, ask.desk), eq(opsDraft.status, 'waiting'))).orderBy(asc(opsDraft.createdAt)).limit(ask.rows)
  ])
  return {
    desk: AI_DESKS[ask.desk].name,
    // Not the app's own, nor a note: those can name a lead, which is another tool's to give
    tasks: tasks.filter(t => t.why === 'drafted' && !t.subjectType).slice(0, ask.rows).map(t => ({ id: t.id, title: t.title, times: t.times, since: t.createdAt.toISOString() })),
    // The page of System → AI desks shows as many, and so does this
    mostShown: AI_DESK_KEEPS.tasksShown,
    drafts: drafts.map(d => ({ id: d.id, kind: d.kind, title: d.title, since: d.createdAt.toISOString() }))
  }
}
