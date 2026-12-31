/**
 * What each tool takes (#1092, D497), once: the API checks a call against it,
 * and the MCP server describes it from the same shape. Each is strict, so an
 * answer a desk may not give (a stage, a pin, a contact, a price) isn't
 * dropped without a word: the call is refused.
 */
import { z } from '../../../shared/app/utils/zod'
import { AI_DESK_KEEPS } from '../../../concierge/shared/utils/aiDesks'
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { ATLAS_STAGES, ATLAS_TEXT } from '../../../field/shared/utils/atlas'
import { LEAD_KINDS, LEAD_STAGES, LEAD_TEXT } from '../../../pipeline/shared/utils/pipeline'
import { publicUrl } from '../../../pipeline/shared/utils/salesDesk'
import { OPS_DRAFT_KINDS, OPS_TEXT, type OpsDraftKind, type OpsToolName } from '../../shared/utils/opsTools'

/** Held to its length as it will be kept: what stands for a number taken out can be longer than the number */
const words = (max: number, about: string, min = 1) => z.string().trim().min(min).max(max).refine(s => { const n = scrubContact(s).text.trim().length; return n >= min && n <= max }, `Without the numbers and emails in it, it has to be ${min} to ${max} characters.`).describe(about)
/** A public page. A number in the address itself can be somebody's (wa.me/233…), so one that long is refused */
const page = z.string().trim().max(OPS_TEXT.url).refine((u) => { const url = publicUrl(u); return !!url && !scrubContact(url.replace(/%[0-9a-f]{2}/gi, ' ')).removed.length }, 'Give the public address of the page it comes from, with nobody\'s number in it.')
const rows = z.number().int().min(1).max(500).optional().describe('The most rows to answer with. The settings may give fewer')

export const OPS_ARGS = {
  read_rules: z.object({ rule: z.string().regex(/^R\d{1,3}$/).optional().describe('One rule by its id, like R15. Left out: all of them') }).strict(),
  read_measures: z.object({ rule: z.string().regex(/^R\d{1,3}$/).optional().describe('The measures of one rule, by its id. Left out: all of them') }).strict(),
  read_statuses: z.object({ day: z.iso.date().optional().describe('Any day, YYYY-MM-DD: the last week that had ended by then. Left out: the latest') }).strict(),
  read_pipeline: z.object({ stage: z.enum(LEAD_STAGES).optional(), kind: z.enum(LEAD_KINDS).optional(), limit: rows }).strict(),
  read_atlas: z.object({
    kind: z.string().max(40).optional().describe('A kind by its key, as this tool lists them'),
    area: z.string().max(100).optional().describe('An area by its name, as this tool lists them'),
    stage: z.enum(ATLAS_STAGES).optional(),
    query: z.string().max(100).optional().describe('Words in its name'),
    limit: rows
  }).strict(),
  read_tasks: z.object({}).strict(),
  read_asks: z.object({}).strict(),
  create_draft: z.object({
    kind: z.enum(Object.keys(OPS_DRAFT_KINDS) as [OpsDraftKind, ...OpsDraftKind[]]),
    title: words(OPS_TEXT.title, 'What it is, in a few words'),
    body: words(OPS_TEXT.body, 'The words themselves. Phone numbers, emails and codes are taken out'),
    source: page.optional().describe('The public page it rests on')
  }).strict(),
  create_task: z.object({
    title: words(AI_DESK_KEEPS.titleChars, 'What to do, in a few words'),
    note: words(AI_DESK_KEEPS.noteChars, 'What they need to know, in one to three sentences. No names, phone numbers or emails').optional()
  }).strict(),
  create_lead: z.object({
    kind: z.enum(LEAD_KINDS).exclude(['organiser']).describe('An organiser is a person, so a person adds one'),
    name: words(LEAD_TEXT.name, 'The business or body by its name, never a person', 2),
    source: page.describe('The public page you found it on'),
    why: words(300, 'Why it might suit them, in a sentence or two')
  }).strict(),
  create_atlas_entry: z.object({
    name: words(ATLAS_TEXT.name, 'What people call it', 2),
    kind: z.string().max(40).describe('A kind by its key, as read_atlas lists them'),
    area: z.string().max(100).optional().describe('An open area by its name, when it is in one'),
    source: page.describe('The public page you read about it on'),
    why: words(600, 'What happens there, and why it might be worth a scout\'s visit')
  }).strict(),
  propose_atlas_lead: z.object({
    name: words(ATLAS_TEXT.name, 'What the page calls it', 3),
    kind: z.string().max(40).describe('A kind by its key, as read_atlas lists them'),
    source: page.describe('The public page you read about it on'),
    quote: words(300, 'The page\'s own words that show what happens there', 12).optional(),
    why: words(300, 'Why a visitor might like it, in a sentence')
  }).strict()
} as const satisfies Record<OpsToolName, z.ZodType>
export type OpsArgs<K extends OpsToolName> = z.infer<typeof OPS_ARGS[K]>

/** What is wrong with a call, naming the argument and never what was sent in it */
export const argsProblem = (e: z.ZodError): string => {
  const i = e.issues[0]!
  const at = i.path.join('.')
  if (i.code === 'unrecognized_keys') return `There is no "${i.keys.map(k => k.slice(0, 40)).join('", "')}" to give${at ? ` in ${at}` : ''}.`
  return `${at || 'The arguments'}: ${i.message}`
}
