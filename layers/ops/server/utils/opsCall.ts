import type { H3Event } from 'h3'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { isActivityId, withoutContacts } from '../../../activity/shared/utils/activity'
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { OPS_RULES, type OpsRules } from '../../shared/utils/opsRules'
import { isOpsTool, OPS_REFUSALS, OPS_TOOLS, type OpsRefusal, type OpsToolName } from '../../shared/utils/opsTools'
import { argsProblem, OPS_ARGS, type OpsArgs } from '../ops/args'
import { leaveAtlasEntry, leaveAtlasLead, leaveDraft, leaveLead, leaveOpsTask } from '../ops/leave'
import { readAsks, readAtlas, readMeasures, readPipeline, readRules, readStatuses, readTasks, type OpsAsk } from '../ops/reads'
import { countOpsCall, leftNothing, mayLeave, opsCaller, type OpsCaller } from './opsTokens'

/**
 * One call by a desk outside the app (#1092, D497, D498): the API's routes and
 * the MCP server both come through here, so neither can do what the other
 * can't. In order: a token that opens something, the token's calls a
 * minute, the switch, a tool on its list, the arguments, room left today; then a line in
 * the event log; then the tool. No line, no answer.
 */
const RUN: { [K in OpsToolName]: (a: OpsArgs<K>, ask: OpsAsk) => Promise<unknown> } = {
  read_rules: readRules,
  read_measures: readMeasures,
  read_statuses: readStatuses,
  read_pipeline: readPipeline,
  read_atlas: readAtlas,
  read_tasks: readTasks,
  read_asks: readAsks,
  create_draft: leaveDraft,
  create_task: leaveOpsTask,
  create_lead: leaveLead,
  create_atlas_entry: leaveAtlasEntry,
  propose_atlas_lead: leaveAtlasLead
}

const refuse = (statusCode: number, why: OpsRefusal) => createError({ statusCode, statusMessage: OPS_REFUSALS[why].replace(/→/g, '>'), data: { why } })
/** Wrong tokens tried from one place in a minute, before it has to wait: fixed, as sign-in's is */
const WRONG_A_MINUTE = 20

/** Whose call this is, or a refusal. A cookie never counts: a browser signed in as a sys-admin opens nothing here */
export async function requireOpsCaller(event: H3Event): Promise<{ caller: OpsCaller, rules: OpsRules }> {
  setHeader(event, 'cache-control', 'no-store')
  const caller = await opsCaller(getRequestHeader(event, 'authorization'))
  if (!caller) {
    if (!allowRequest(`ops-wrong:${clientIp(event)}`, WRONG_A_MINUTE, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries. Wait a minute.' })
    setHeader(event, 'www-authenticate', 'Bearer')
    throw createError({ statusCode: 401, statusMessage: 'Send a token that works, as Authorization: Bearer ops_...' })
  }
  const rules = await rulesNow(OPS_RULES)
  if (!allowRequest(`ops:${caller.id}`, rules.aMinute, 60_000)) {
    // Once a minute: a flood isn't let into the log either
    if (allowRequest(`ops-flood:${caller.id}`, 1, 60_000)) await told('ops.refused', caller, null, 'too_many')
    throw refuse(429, 'too_many')
  }
  if (rules.switch !== 'on') { await told('ops.refused', caller, null, 'switched_off'); throw refuse(403, 'switched_off') }
  return { caller, rules }
}

const DAYS = /(\b20\d\d-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z?)?)/
/** Every string without a phone number, an email or a code, whoever typed it: the last look before an answer leaves (D497). A day and its time look like a number, and aren't one */
export function withoutAnyContact<T>(v: T): T {
  // An id is digits and hyphens too
  if (typeof v === 'string') return (isActivityId(v as unknown) ? v : withoutContacts(v.split(DAYS).map((part, i) => i % 2 ? part : scrubContact(part).text).join(''))) as T
  if (Array.isArray(v)) return v.map(withoutAnyContact) as T
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withoutAnyContact(x)])) as T
  return v
}

type Why = OpsRefusal | 'failed' | 'declined' | 'bad_arguments' | 'no_such_tool'
/** One line a call, or a refusal: the desk, its token and the tool. Never an argument or an answer (D402) */
const told = (action: 'ops.called' | 'ops.refused' | 'ops.failed', c: OpsCaller, tool: OpsToolName | null, reason?: Why) =>
  trace({ action, level: 'platform', outcome: action === 'ops.called' ? 'success' : 'failure', subject: { type: 'ops_token', id: c.id }, facts: { desk: c.desk, tool, reason } })

/** A tool this token hasn't, or that there isn't: only a name of ours is written down */
export const opsRefused = (c: OpsCaller, name: unknown) => isOpsTool(name) ? told('ops.refused', c, name, 'not_its_tool') : told('ops.refused', c, null, 'no_such_tool')

export async function opsCall(caller: OpsCaller, rules: OpsRules, name: string, args: unknown): Promise<unknown> {
  if (!isOpsTool(name) || !caller.tools.includes(name)) {
    await opsRefused(caller, name)
    throw isOpsTool(name) ? refuse(403, 'not_its_tool') : createError({ statusCode: 404, statusMessage: 'There is no such tool.' })
  }
  const read = OPS_ARGS[name].safeParse(args ?? {})
  if (!read.success) await told('ops.refused', caller, name, 'bad_arguments')
  if (!read.success) throw createError({ statusCode: 400, statusMessage: 'Those arguments can\'t be used.', data: { problem: argsProblem(read.error) } })
  const leaves = OPS_TOOLS[name].kind === 'drafts'
  if (leaves && !await mayLeave(caller.id, rules.aDay)) { await told('ops.refused', caller, name, 'over_cap'); throw refuse(429, 'over_cap') }
  if (!await told('ops.called', caller, name)) throw createError({ statusCode: 503, statusMessage: 'The call could not be written down, so there is no answer. Try again in a minute.' })
  await countOpsCall(caller.id)
  try {
    return withoutAnyContact(await (RUN[name] as (a: unknown, ask: OpsAsk) => Promise<unknown>)(read.data, { desk: caller.desk, tokenId: caller.id, rows: rules.rows }))
  }
  catch (e) {
    // Nothing was left, so it isn't one of the day's
    if (leaves) await leftNothing(caller.id)
    const known = (e as { statusCode?: number }).statusCode
    await told('ops.failed', caller, name, known && known < 500 ? 'declined' : 'failed')
    if (known) throw e
    // The database's own message quotes what was being saved: its code alone is logged
    console.error(`[ops] ${name} failed: ${(e as { cause?: { code?: string } }).cause?.code ?? (e as Error)?.name}`)
    throw createError({ statusCode: 500, statusMessage: 'Something went wrong on our side. Try again in a minute.' })
  }
}
