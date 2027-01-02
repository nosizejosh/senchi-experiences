import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

/**
 * #572 (D233): the smoke test runs as parallel groups, and a step runs only in
 * the groups its `if` names. A misspelt group would skip that check in every run
 * without a sound, and a step that reads what another step left behind (a shared
 * plan's link, the live day's link, the admin's cookie jar) fails or, worse,
 * checks less, if it lands in a group where the writer doesn't run.
 */
type Step = { name?: string, if?: string, run?: string, uses?: string }
const doc = parse(readFileSync(join(__dirname, '../../../.github/workflows/smoke.yml'), 'utf8'))
const job = doc.jobs.smoke as { strategy: { matrix: { group: string[] } }, steps: Step[] }
const groups = job.strategy.matrix.group
const label = (s: Step) => s.name ?? s.uses ?? '?'

/** The groups a step runs in: every group unless its `if` names some */
function groupsOf(step: Step, all: string[]): string[] {
  const cond = step.if ?? ''
  if (!cond.includes('matrix.group')) return all
  if (cond.split('matrix.group').length > 2) throw new Error(`name the groups once, in one contains(fromJSON(…)): "${cond}"`)
  const one = cond.match(/matrix\.group == '([^']+)'/)
  if (one) return [one[1]!]
  const many = cond.match(/contains\(fromJSON\('(\[[^\]]*\])'\), matrix\.group\)/)
  if (many) return JSON.parse(many[1]!) as string[]
  throw new Error(`can't read the groups in "${cond}"`)
}

// The steps every group runs (set-up and the server log); any other step names its groups, or it runs four times
const everywhere = ['actions/checkout', 'actions/setup-node', 'Install dependencies', 'Create Supabase roles', 'Apply migrations', 'Load the catalogue seeds',
  'actions/download-artifact', 'Unpack the build', 'Start production server', 'No unhandled server errors', 'No guest contact details', 'No email addresses in the audit log', 'Server log']

// What a step leaves for later steps, and how a later step reads it
const handoffs = [
  { what: 'the shared plan link (.group-page)', writes: /KEEP_GROUP=1/, reads: /cat \.group-page/ },
  { what: 'the live day links (.live-page)', writes: /KEEP_LIVE=1/, reads: /cat \.live-page/ },
  { what: 'the album link and key (.memories-page)', writes: /KEEP_ALBUM=1/, reads: /cat \.memories-page/ },
  { what: 'a paid booking\'s page (.booking-page, #488)', writes: /KEEP_BOOKING=1/, reads: /cat \.booking-page/ },
  { what: 'a trip to rate and a rated page (.rating-pages, #742)', writes: /KEEP_RATINGS=1/, reads: /cat \.rating-pages/ },
  { what: 'a hunt\'s page and its players (.hunt-page, .hunt-keep, #934)', writes: /KEEP_HUNT=1/, reads: /cat \.hunt-page|hunt-flow-check\.mjs/ },
  { what: 'the trips of People around (.around-page, .around-keep, #935)', writes: /KEEP_AROUND=1/, reads: /\.around-page|around-flow-check\.mjs/ },
  { what: 'the admin cookie jar (/tmp/cj)', writes: /-c \/tmp\/cj\s/, reads: /-b \/tmp\/cj\s/ },
  // Through the database, so no file names it: the gate opens one booking and the partner with trips (#471, #977)
  { what: 'a booking and a partner\'s trip for the back office gate', writes: /KEEP_LIVE=1/, reads: /AXE_BACKOFFICE=/ }
]

describe('smoke groups (#572)', () => {
  it('a step runs in every group only if it is set-up or the server log', () => {
    const bad = job.steps.filter(s => groupsOf(s, groups).length === groups.length && !everywhere.some(e => label(s) === e || label(s).startsWith(`${e} `) || label(s).startsWith(`${e}@`)))
    expect(bad.map(label)).toEqual([])
  })

  it('names only groups the matrix has, and every group has steps of its own', () => {
    const bad: string[] = []
    const own = new Map(groups.map(g => [g, 0]))
    for (const s of job.steps) {
      const gs = groupsOf(s, groups)
      for (const g of gs) if (!groups.includes(g)) bad.push(`${label(s)}: no group "${g}"`)
      if (gs.length < groups.length) for (const g of gs) own.set(g, (own.get(g) ?? 0) + 1)
    }
    expect(bad).toEqual([])
    expect([...own].filter(([, n]) => n === 0).map(([g]) => g)).toEqual([])
  })

  it('a step that reads what another left runs only where that one runs first', () => {
    const bad: string[] = []
    for (const h of handoffs) {
      const ran = new Set<string>()
      for (const s of job.steps) {
        const gs = groupsOf(s, groups)
        // A step that writes it may read it back itself
        if (h.writes.test(s.run ?? '')) for (const g of gs) ran.add(g)
        if (h.reads.test(s.run ?? '')) for (const g of gs) if (!ran.has(g)) bad.push(`${label(s)} reads ${h.what} in "${g}", where nothing wrote it first`)
      }
    }
    expect(bad).toEqual([])
  })

  it('every group but admin makes the admin an owner of Senchi first; admin keeps it in the security step', () => {
    // In one job the security step set it, and back-office checks after it relied on it. Admin's smoke lines
    // before that step prove the sys-admin bypass (D24), so admin keeps the old order
    const own = job.steps.find(x => x.name?.startsWith('The admin owns Senchi Retreat'))!
    expect(groupsOf(own, groups).sort()).toEqual(groups.filter(g => g !== 'admin').sort())
    const security = job.steps.find(x => x.name?.startsWith('Security checks'))!
    expect(groupsOf(security, groups)).toEqual(['admin'])
    expect(security.run).toMatch(/insert into member .* where o\.slug = 'senchi'/)
  })

  it('every group checks its own server log, even after a failed check', () => {
    for (const name of ['No unhandled server errors', 'No guest contact details in the server log', 'No email addresses in the audit log (#729)']) {
      const s = job.steps.find(x => x.name?.startsWith(name))
      expect(s, name).toBeTruthy()
      expect(groupsOf(s!, groups)).toEqual(groups)
      expect(s!.if, name).toMatch(/!cancelled\(\)/)
    }
  })

  it('the back office\'s accessibility gate runs in two halves, and both are there (#1446)', () => {
    const gate = job.steps.filter(s => /AXE_BACKOFFICE=/.test(s.run ?? ''))
    expect(gate).toHaveLength(1)
    expect(groupsOf(gate[0]!, groups).sort()).toEqual(['backoffice', 'backoffice-dark'])
    // Which half by the group's name; a third group, or one renamed, would run light twice and dark never
    expect(gate[0]!.run).toContain("AXE_BACKOFFICE=${{ matrix.group == 'backoffice-dark' && 'dark' || 'light' }} ")
  })

  it('a build on GitHub has the memory it needs on a private repository\'s machine (#1446)', () => {
    for (const f of ['ci.yml', 'smoke.yml']) {
      const jobs = Object.values(parse(readFileSync(join(__dirname, '../../../.github/workflows', f), 'utf8')).jobs) as { steps: Step[] }[]
      const builds = jobs.flatMap(j => j.steps).filter(s => /npm run build/.test(s.run ?? ''))
      expect(builds.map(s => s.run), f).toEqual(['NODE_OPTIONS=--max-old-space-size=6144 npm run build'])
    }
  })

  it('every group runs the build job\'s build, never its own', () => {
    expect(job.steps.some(s => /npm run build/.test(s.run ?? ''))).toBe(false)
    expect(job.steps.some(s => s.uses?.startsWith('actions/download-artifact'))).toBe(true)
  })

  it('stops the server by its number, never by searching for its path: that stops the shell it runs in too (#1047)', () => {
    const runs = job.steps.map(s => s.run ?? '')
    expect(runs.filter(r => /\b(pkill|killall|pgrep)\b/.test(r))).toEqual([])
    const starts = runs.join('\n').match(/nohup node \.output\/server\/index\.mjs [^\n]*&\n[^\n]*/g) ?? []
    expect(starts.length).toBe(2)
    expect(starts.filter(s => !s.endsWith('echo $! > server.pid'))).toEqual([])
  })

  it('quotes a step name with " #" in it: unquoted, YAML ends the name there (#1149)', () => {
    const cut = readFileSync(join(__dirname, '../../../.github/workflows/smoke.yml'), 'utf8').split('\n').filter(l => /^\s*- name:\s*[^'"\s].*\s#/.test(l)).map(l => l.trim())
    expect(cut).toEqual([])
  })

  it('the trail walk names the step that leaves its album (#1149)', () => {
    const named = /run the smoke step "([^"]+)"/.exec(readFileSync(join(__dirname, '../../../scripts/trail-flow-check.mjs'), 'utf8').replaceAll('\\\'', '\''))?.[1]
    expect(job.steps.filter(s => s.name?.startsWith(named ?? 'none named'))).toHaveLength(1)
  })
})
