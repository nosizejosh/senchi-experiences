/**
 * The ops API (#1092, D497, D498): what a desk outside the app may do is this
 * list, and what it leaves is a draft by what it is. `scripts/ops-check.mjs`
 * tries it on a real server and counts every table before and after.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { doorsOpened } from '../../../scripts/pr-guard.mjs'
import { argsProblem, OPS_ARGS } from '../../../layers/ops/server/ops/args'
import { opsMcpTools } from '../../../layers/ops/server/ops/mcp'
import { isOpsTool, OPS_TOOL_NAMES, OPS_TOOLS, opsTokenState, type OpsToolName } from '../../../layers/ops/shared/utils/opsTools'
import { OPS_RULES } from '../../../layers/ops/shared/utils/opsRules'

const root = join(__dirname, '../../..')
const text = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '')
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'layers/ops'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => f.endsWith('.ts'))
const LEAVE = 'layers/ops/server/ops/leave.ts'
const READS = 'layers/ops/server/ops/reads.ts'
const PAGE = 'https://example.com/a'

/** The least each may be given */
const LEAST: Record<OpsToolName, Record<string, unknown>> = {
  read_rules: {}, read_measures: {}, read_statuses: {}, read_pipeline: {}, read_atlas: {}, read_tasks: {}, read_asks: {},
  create_draft: { kind: 'post', title: 'A title', body: 'Words' }, create_task: { title: 'Do this' },
  create_lead: { kind: 'company', name: 'Volta Foods', source: PAGE, why: 'They plan a team day.' },
  create_atlas_entry: { name: 'Kente weaving', kind: 'craft', source: PAGE, why: 'Weavers show their looms.' },
  propose_atlas_lead: { name: 'Kente weaving', kind: 'craft', source: PAGE, why: 'Weavers show their looms.' }
}
/** What a person decides, that no desk may bring */
const NOT_THEIRS = {
  status: 'used', stage: 'won', published: true, approved: true, ownerId: crypto.randomUUID(), organizationId: crypto.randomUUID(), sendTo: 'a@example.com', phone: '0241234567', contactName: 'Ama', contactPhone: '0241234567',
  valuePesewas: 100, guestPricePesewas: 100, lat: 6.2, lng: 0.1, verifiedOn: '2027-01-01', productId: crypto.randomUUID(), rates: [], desk: 'finance', id: crypto.randomUUID()
}

describe('what a desk may call', () => {
  it('is this list: a new tool is added here by a person who looked at what it does', () => {
    expect(Object.entries(OPS_TOOLS).map(([n, t]) => `${t.kind} ${n}`)).toEqual([
      'reads read_rules', 'reads read_measures', 'reads read_statuses', 'reads read_pipeline', 'reads read_atlas', 'reads read_tasks', 'reads read_asks',
      'drafts create_draft', 'drafts create_task', 'drafts create_lead', 'drafts create_atlas_entry', 'drafts propose_atlas_lead'
    ])
    expect(isOpsTool('toString')).toBe(false)
  })
  it.each(OPS_TOOL_NAMES)('%s takes what it needs, and refuses anything a person decides', (name) => {
    expect(OPS_ARGS[name].safeParse(LEAST[name]).success).toBe(true)
    for (const [k, v] of Object.entries(NOT_THEIRS)) {
      // read_pipeline and read_atlas ask by stage; they don't set one
      if (k === 'stage' && OPS_TOOLS[name].kind === 'reads') continue
      const r = OPS_ARGS[name].safeParse({ ...LEAST[name], [k]: v })
      expect(r.success, k).toBe(false)
      expect(argsProblem(r.error!), k).toBe(`There is no "${k}" to give.`)
    }
  })
  it('a page is a public address; an organiser is a person, so a person adds one', () => {
    for (const source of ['http://localhost/a', 'https://10.0.0.1/a', 'file:///etc/passwd', 'javascript:alert(1)', 'https://example.com/?m=ama@example.com', 'https://wa.me/233241234567', 'https://example.com/call/024%20123%204567', '']) {
      expect(OPS_ARGS.create_lead.safeParse({ ...LEAST.create_lead, source }).success, source).toBe(false)
      expect(OPS_ARGS.create_atlas_entry.safeParse({ ...LEAST.create_atlas_entry, source }).success, source).toBe(false)
    }
    expect(OPS_ARGS.create_lead.safeParse({ ...LEAST.create_lead, kind: 'organiser' }).success).toBe(false)
  })
  it('is held to its length as it is kept, with what stands for a number in it', () => {
    const title = `${'x'.repeat(107)} a@bc.gh`
    expect(title.length).toBeLessThan(120)
    expect(OPS_ARGS.create_draft.safeParse({ ...LEAST.create_draft, title }).success).toBe(false)
    expect(OPS_ARGS.create_draft.safeParse({ ...LEAST.create_draft, title: title.slice(20) }).success).toBe(true)
  })
  it('a refusal names the argument, never what was sent in it', () => {
    const r = OPS_ARGS.create_draft.safeParse({ ...LEAST.create_draft, kind: 'Ama 0241234567' })
    expect(argsProblem(r.error!)).toMatch(/^kind: /)
    expect(argsProblem(r.error!)).not.toMatch(/Ama|024/)
  })
  it('the MCP server lists a token\'s own tools, with the same arguments', () => {
    const t = opsMcpTools(['read_rules', 'create_lead'])
    expect(t.map(x => [x.name, x.annotations.readOnlyHint, x.annotations.destructiveHint])).toEqual([['read_rules', true, false], ['create_lead', false, false]])
    expect(t[1]!.inputSchema).toMatchObject({ type: 'object', required: ['kind', 'name', 'source', 'why'], additionalProperties: false })
  })
})

describe('nothing it does is more than a draft (#1092)', () => {
  it('leaves each thing in its first state, written in the code', () => {
    const t = text(LEAVE)
    expect(t).toContain('status: \'waiting\' }')
    expect(t).toContain('stage: \'found\', contactName: null, contactRole: null, valuePesewas: null, nextStep: null, nextOn: null')
    expect(t).toContain('}, null, null)')
    expect(t).toContain('leaveTask({ desk: ask.desk, why: \'drafted\', title: a.title, note: a.note })')
    expect(t).toContain('addEntry(null, { source: \'lead\', name: plainName(a.name), category: a.kind, about: clean(a.why), sourceNote: publicUrl(a.source)!, ...(areaId ? { areaId } : {}) })')
  })
  it('adds and never changes or deletes; what reads only reads', () => {
    expect(text(LEAVE)).not.toMatch(/\.update\(|\.delete\(|\.execute\(|\bsql`/)
    expect(text(READS)).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.execute\(|\bsql`/)
  })
  it('uses only these functions of the other layers', () => {
    const used = (f: string) => [...text(f).matchAll(/import (?!type)\{([^}]+)\} from '(?!~~)(\.\.[^']+)'/g)].flatMap(m => m[1]!.split(',').map(x => x.trim()).filter(x => x && !x.startsWith('type '))).sort()
    expect(used(LEAVE)).toEqual(['AI_DESKS', 'AI_DESK_KEEPS', 'DRAFTS_SHOWN', 'PipelineError', 'addEntry', 'addLead', 'atlasOffice', 'leaveTask', 'proposeFromDesk', 'publicUrl', 'scrubContact', 'trace', 'waitingCounts'])
    expect(used(READS)).toEqual(['AI_DESKS', 'AI_DESK_KEEPS', 'asksForDesks', 'atlasOffice', 'controlRoomWeek', 'latestMeasures', 'listLeads', 'theRulebook', 'waitingTasks'])
  })
  it('no file of its sends, pays, publishes, asks a model or opens an address', () => {
    for (const f of files) expect(text(f), f).not.toMatch(/resend|emails\.send|sendSms|sendPush|sendWhatsApp|sendTemplate|notifyGuest|alertTeam|paystack|refund|usePayoutService|approve|askDesk|\$fetch|\bfetch\(|status: 'published'/i)
  })
  it('one place in it makes a draft, and only a person\'s page says what became of one', () => {
    expect(files.filter(f => /\.insert\(opsDraft\)/.test(text(f)))).toEqual([LEAVE])
    expect(files.filter(f => /\.update\(opsDraft\)/.test(text(f)))).toEqual(['layers/ops/server/utils/opsDrafts.ts'])
    expect(text('layers/ops/server/api/admin/ops/drafts/[id]/done.post.ts')).toContain('await requireSysAdmin(event)')
  })
})

describe('who gets in (D498)', () => {
  it('each route of a desk asks for its token first, and each page\'s for a sys-admin', () => {
    const desk = files.filter(f => f.startsWith('layers/ops/server/api/ops/'))
    const page = files.filter(f => f.startsWith('layers/ops/server/api/admin/'))
    expect([desk.length, page.length]).toEqual([3, 4])
    // One message a time, or twenty calls count as one
    expect(text('layers/ops/server/api/ops/mcp.ts')).toContain('if (Array.isArray(body)) throw')
    for (const f of desk) expect(text(f), f).toMatch(/defineEventHandler\(async \(event\) => \{\n {2}const \{ caller(?:, rules)? \} = await requireOpsCaller\(event\)\n/)
    for (const f of page) expect(text(f), f).toMatch(/defineEventHandler\(async \(event\) => \{\n {2}(?:const me = )?await require(?:SysAdmin|MoneyAdmin)\(event\)\n/)
    expect(text('layers/ops/server/api/admin/ops/tokens/index.post.ts')).toContain('await requireMoneyAdmin(event)')
  })
  it('a token is kept as its hash alone, and nothing logs one', () => {
    const t = text('layers/ops/server/utils/opsTokens.ts')
    expect(t.match(/tokenHash: hashOf\(token\)/g)).toHaveLength(1)
    expect(t).not.toMatch(/console\./)
    expect(text('server/database/schema/ops.ts')).not.toMatch(/token: text\(/)
  })
  it('works until it runs out or is revoked', () => {
    const at = new Date('2027-01-10T00:00:00Z')
    expect(opsTokenState({ expiresAt: '2027-01-10T00:00:01Z', revokedAt: null }, at)).toBe('live')
    expect(opsTokenState({ expiresAt: '2027-01-10T00:00:00Z', revokedAt: null }, at)).toBe('expired')
    expect(opsTokenState({ expiresAt: '2027-02-10T00:00:00Z', revokedAt: '2027-01-09T00:00:00Z' }, at)).toBe('revoked')
  })
  it('the docs guard labels its token and what that opens a one-way door', () => {
    for (const f of ['layers/ops/server/ops/leave.ts', 'layers/ops/server/utils/opsTokens.ts', 'layers/ops/shared/utils/opsTools.ts']) expect(doorsOpened([f]), f).toContain('Auth, permissions and RLS')
  })
  it('is off until somebody switches it on', () => expect(OPS_RULES.defaults.switch).toBe('off'))
})
