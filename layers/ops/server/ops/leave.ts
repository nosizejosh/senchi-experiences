/**
 * What a desk may leave (#1092, D497): five things, each a draft by what it
 * is. A person, and only a person, does the next thing with any of them.
 *
 * | Leaves | It is | Until a person |
 * | --- | --- | --- |
 * | `ops_draft` | words, waiting | copies them |
 * | `ai_desk_task` | a task, waiting | does it |
 * | `pipeline_lead` | Found, no owner, value or contact | gives it an owner |
 * | `atlas_entry` | heard of: no pin, contact, rate or product | sends a scout |
 * | `atlas_lead` | waiting, and no entry | says yes |
 *
 * The state is written here, never taken from a call: `args.ts` refuses a call
 * that brings one. This file adds and never changes or deletes (`ops.test.ts`),
 * and `scripts/ops-check.mjs` counts every table before and after each.
 */
import { eq } from 'drizzle-orm'
import { opsDraft } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { AI_DESK_KEEPS, AI_DESKS } from '../../../concierge/shared/utils/aiDesks'
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { leaveTask, waitingCounts } from '../../../concierge/server/utils/deskTasks'
import { addEntry, atlasOffice } from '../../../field/server/utils/atlas'
import { proposeFromDesk } from '../../../field/server/utils/atlasDiscovery'
import { addLead, PipelineError } from '../../../pipeline/server/utils/leads'
import { publicUrl } from '../../../pipeline/shared/utils/salesDesk'
import { DRAFTS_SHOWN } from '../utils/opsDrafts'
import type { OpsArgs } from './args'
import type { OpsAsk } from './reads'

const clean = (s: string) => scrubContact(s).text.trim()
const no = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })
/** A name with a number or an email in it isn't a name */
const plainName = (s: string) => {
  const r = scrubContact(s)
  if (r.removed.length) throw no(422, 'name: it has a phone number, an email or a code in it.')
  return r.text
}

export async function leaveDraft(a: OpsArgs<'create_draft'>, ask: OpsAsk) {
  const [title, body] = [clean(a.title), clean(a.body)]
  if (await getAdminDB().$count(opsDraft, eq(opsDraft.status, 'waiting')) >= DRAFTS_SHOWN) throw no(409, `${DRAFTS_SHOWN} drafts wait for a person already. Leave more once they have seen to those.`)
  const id = await getAdminDB().transaction(async (tx) => {
    const [row] = await tx.insert(opsDraft).values({ desk: ask.desk, tokenId: ask.tokenId, kind: a.kind, title, body, sourceUrl: a.source ? publicUrl(a.source) : null, status: 'waiting' }).returning({ id: opsDraft.id })
    await trace({ action: 'ops.draft_left', level: 'platform', subject: { type: 'ops_draft', id: row!.id }, facts: { desk: ask.desk } }, tx)
    return row!.id
  })
  return { id, status: 'waiting', where: 'System → Ops access, for a person to copy or drop' }
}

export async function leaveOpsTask(a: OpsArgs<'create_task'>, ask: OpsAsk) {
  // The page shows no more than these, so one more would hide what somebody hasn't seen
  if (((await waitingCounts())[ask.desk] ?? 0) >= AI_DESK_KEEPS.tasksShown) throw no(409, `${AI_DESK_KEEPS.tasksShown} tasks wait under this desk already. Leave more once a person has seen to those.`)
  const id = await leaveTask({ desk: ask.desk, why: 'drafted', title: a.title, note: a.note })
  if (!id) throw no(503, 'The task could not be kept just now. Try again in a minute.')
  return { id, status: 'waiting', where: 'System → AI desks, for a person to do' }
}

export async function leaveLead(a: OpsArgs<'create_lead'>, ask: OpsAsk) {
  const url = publicUrl(a.source)!
  try {
    const { id } = await addLead({
      kind: a.kind, name: plainName(a.name), stage: 'found', contactName: null, contactRole: null, valuePesewas: null, nextStep: null, nextOn: null,
      source: `The ${AI_DESKS[ask.desk].name} desk, from ${new URL(url).hostname}`.slice(0, 120), notes: `${clean(a.why)}\n${url}`
    }, null, null)
    return { id, status: 'found', where: 'System → Pipeline, with no owner until a person takes it' }
  }
  catch (e) {
    if (e instanceof PipelineError) throw no(e.statusCode, e.message)
    throw e
  }
}

export async function leaveAtlasEntry(a: OpsArgs<'create_atlas_entry'>) {
  let areaId: string | null = null
  if (a.area) {
    const { areas } = await atlasOffice()
    areaId = areas.find(x => x.open && x.name.toLowerCase() === a.area!.trim().toLowerCase())?.id ?? null
    if (!areaId) throw no(422, 'area: there is no open area with that name. read_atlas lists them.')
  }
  const { id } = await addEntry(null, { source: 'lead', name: plainName(a.name), category: a.kind, about: clean(a.why), sourceNote: publicUrl(a.source)!, ...(areaId ? { areaId } : {}) })
  return { id, status: 'heard', where: 'System → Atlas, only heard of until a scout finds it' }
}

/** For a yes or no with the pages' and guests' own leads (#1111, D499) */
export async function leaveAtlasLead(a: OpsArgs<'propose_atlas_lead'>) {
  const { id } = await proposeFromDesk({ name: plainName(a.name), category: a.kind, sourceUrl: publicUrl(a.source)!, quote: a.quote ? clean(a.quote) : null, why: clean(a.why) })
  return { id, status: 'waiting', where: 'System → Atlas leads, for a person to say yes or no to' }
}
