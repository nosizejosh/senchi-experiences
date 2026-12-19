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
  const one = cond.match(/matrix\.group == '([^']+)'/)
  if (one) return [one[1]!]
  const many = cond.match(/contains\(fromJSON\('(\[[^\]]*\])'\), matrix\.group\)/)
  if (many) return JSON.parse(many[1]!) as string[]
  throw new Error(`can't read the groups in "${cond}"`)
}

// What a step leaves for later steps, and how a later step reads it
const handoffs = [
  { what: 'the shared plan link (.group-page)', writes: /KEEP_GROUP=1/, reads: /cat \.group-page/ },
  { what: 'the live day links (.live-page)', writes: /KEEP_LIVE=1/, reads: /cat \.live-page/ },
  { what: 'the admin cookie jar (/tmp/cj)', writes: /-c \/tmp\/cj\s/, reads: /-b \/tmp\/cj\s/ }
]

describe('smoke groups (#572)', () => {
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

  it('every group makes the admin an owner of Senchi, and checks its own server log', () => {
    // The membership was set by the security step in one job, and back-office checks in other groups relied on it
    for (const name of ['The admin owns Senchi Retreat', 'No unhandled server errors', 'No guest contact details in the server log']) {
      const s = job.steps.find(x => x.name?.startsWith(name))
      expect(s, name).toBeTruthy()
      expect(groupsOf(s!, groups)).toEqual(groups)
    }
  })

  it('every group runs the build job\'s build, never its own', () => {
    expect(job.steps.some(s => /npm run build/.test(s.run ?? ''))).toBe(false)
    expect(job.steps.some(s => s.uses?.startsWith('actions/download-artifact'))).toBe(true)
  })
})
