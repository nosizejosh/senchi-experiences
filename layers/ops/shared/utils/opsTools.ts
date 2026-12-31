/**
 * What a desk outside the app may ask for (#1092, D497): this list and nothing
 * else. `reads` changes nothing; `drafts` leaves one thing for a person, and
 * names it. A tool that pays, sends, publishes, changes or deletes has no kind
 * here to be. Pure: System → Ops access, the API and the tests share it. What
 * each does is in `layers/ops/server/ops/`. docs/code/89-ops-api.md
 */
export type OpsToolKind = 'reads' | 'drafts'

export const OPS_TOOLS = {
  read_rules: { kind: 'reads', label: 'Rules', does: 'The numbered rules, their limits and what crossing one does' },
  read_measures: { kind: 'reads', label: 'Measures', does: 'The latest figure for each rule. What one company or partner owes or did comes with no name' },
  read_statuses: { kind: 'reads', label: 'Statuses', does: 'A week of the control room: red, amber or green, and what changed, with no business named' },
  read_pipeline: { kind: 'reads', label: 'Pipeline', does: 'Leads by stage and next step, never who to ask for or a note' },
  read_atlas: { kind: 'reads', label: 'Atlas', does: 'Experiences by name, kind, area and stage, never a contact, a rate or a pin' },
  read_tasks: { kind: 'reads', label: 'Tasks', does: 'The titles of what this desk has left that still waits for a person' },
  read_asks: { kind: 'reads', label: 'What guests look for', does: 'Things enough guests looked for or wished for that we don\'t sell, and occasions they wait for. Counts, never who' },
  create_draft: { kind: 'drafts', label: 'Leave a draft', does: 'Words for a person to copy and use, or drop, on this page' },
  create_task: { kind: 'drafts', label: 'Leave a task', does: 'A task under this desk in System → AI desks' },
  create_lead: { kind: 'drafts', label: 'Add a lead', does: 'A lead at Found, with no owner, in System → Pipeline' },
  create_atlas_entry: { kind: 'drafts', label: 'Add to the atlas', does: 'An experience we have only heard of, in System → Atlas' },
  propose_atlas_lead: { kind: 'drafts', label: 'Propose an atlas lead', does: 'A lead to say yes or no to, in System → Atlas leads. No entry until somebody says yes' }
} as const satisfies Record<string, { kind: OpsToolKind, label: string, does: string }>

export type OpsToolName = keyof typeof OPS_TOOLS
export const OPS_TOOL_NAMES = Object.keys(OPS_TOOLS) as OpsToolName[]
export const isOpsTool = (v: unknown): v is OpsToolName => typeof v === 'string' && Object.hasOwn(OPS_TOOLS, v)

/** What a draft is for, so a person knows where it goes. None of it goes anywhere by itself */
export const OPS_DRAFT_KINDS = { brief: 'A brief', post: 'A post', message: 'A message', listing: 'A listing', answer: 'An answer page', note: 'A note' } as const
export type OpsDraftKind = keyof typeof OPS_DRAFT_KINDS

/** The most each may have; the database checks the draft's */
export const OPS_TEXT = { label: 60, title: 120, body: 8000, url: 300 } as const

/** Where a token stands: only `live` opens anything */
export type OpsTokenState = 'live' | 'expired' | 'revoked'
export const opsTokenState = (t: { expiresAt: string | Date, revokedAt: string | Date | null }, now = new Date()): OpsTokenState =>
  t.revokedAt ? 'revoked' : new Date(t.expiresAt).getTime() <= now.getTime() ? 'expired' : 'live'

/** Why a call was refused, in words the caller can act on */
export const OPS_REFUSALS = {
  switched_off: 'The ops API is switched off. A sys-admin turns it on in System → Ops access.',
  not_its_tool: 'This token isn\'t for that tool.',
  too_many: 'Too many calls a minute for this token. Wait a minute.',
  over_cap: 'This token has left as much as it may today. It starts again at midnight, Accra time.'
} as const
export type OpsRefusal = keyof typeof OPS_REFUSALS
