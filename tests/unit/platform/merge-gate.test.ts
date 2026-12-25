import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { docsOnly, needed, smokeGroups, STATUS, verdict } from '../../../scripts/merge-gate.mjs'

/** The status a merge waits for (#881): one name for every check, and never green by accident */
const read = (f: string) => readFileSync(join(__dirname, '../../../.github/workflows', f), 'utf8')
const flow = (f: string) => parse(read(f))
const groups = ['admin', 'guest']
let id = 0
const run = (name: string, conclusion: string | null) => ({ id: ++id, name, conclusion, status: conclusion ? 'completed' : 'queued' })
const green = () => needed(false, groups).map(n => run(n, 'success'))
const ask = (runs: ReturnType<typeof run>[], o: { docs?: boolean, self?: { name: string, result: string } } = {}) => verdict({ docs: false, groups, runs, ...o })

describe('the merge gate', () => {
  it('passes only when every check did', () => {
    expect(ask(green()).state).toBe('success')
    for (const name of needed(false, groups)) {
      expect(ask(green().map(r => r.name === name ? run(name, 'failure') : r)), name).toMatchObject({ state: 'failure', why: `Not yet: ${name} failure` })
      expect(ask(green().filter(r => r.name !== name)), name).toMatchObject({ state: 'pending', why: `Waiting for ${name}` })
      // Running again: the old answer no longer counts
      expect(ask([...green(), run(name, null)]).state, name).toBe('pending')
      expect(ask([...green(), run(name, 'timed_out')]).state, name).toBe('failure')
    }
  })
  it('a guard that turns red after green counts, and so does one put right', () => {
    expect(ask([...green(), run('docs-guard', 'failure')]).state).toBe('failure')
    expect(ask([run('docs-guard', 'failure'), ...green()]).state).toBe('success')
    // Asked from inside the guard, which GitHub still calls unfinished
    expect(ask([...green(), run('docs-guard', null)], { self: { name: 'docs-guard', result: 'failure' } }).state).toBe('failure')
    expect(ask([...green(), run('docs-guard', null)], { self: { name: 'docs-guard', result: 'success' } }).state).toBe('success')
  })
  it('a skipped run is no answer; a cancelled guard was replaced; a cancelled smoke group is a no', () => {
    expect(ask([...green(), run('docs-guard', 'skipped')]).state).toBe('success')
    expect(ask([run('build', 'skipped')]).state).toBe('pending')
    expect(ask([...green(), run('docs-guard', 'cancelled')]).state).toBe('pending')
    expect(ask([...green(), run('smoke (admin)', 'cancelled')]).state).toBe('failure')
  })
  it('only docs: the guards alone, since CI and the smoke test leave docs out (D68)', () => {
    expect(docsOnly(['docs/a.md', 'docs/x/y.json', 'CLAUDE.md', '.claude/skills/retro/SKILL.md'])).toBe(true)
    expect(docsOnly(['docs/a.md', 'server/a.ts'])).toBe(false)
    expect(docsOnly([])).toBe(false)
    expect(flow('ci.yml').on.pull_request['paths-ignore']).toEqual(['docs/**', '**/*.md'])
    expect(ask([run('docs-guard', 'success'), run('migration-guard', 'success')], { docs: true }).state).toBe('success')
    expect(ask([run('docs-guard', 'failure'), run('migration-guard', 'success')], { docs: true }).state).toBe('failure')
  })
  it('reads the workflows\' own names, and each that can run by itself answers again', () => {
    const smoke = flow('smoke.yml')
    expect(smokeGroups(read('smoke.yml'))).toEqual(smoke.jobs.smoke.strategy.matrix.group)
    expect(smoke.jobs.smoke.name).toBe('smoke (${{ matrix.group }})')
    expect([smoke.jobs.verdict.needs].flat().sort()).toEqual(Object.keys(smoke.jobs).filter(j => j !== 'verdict').sort())
    expect(smoke.jobs.verdict.if).toMatch(/^always\(\)/)
    // A path filter on the workflow would leave a docs pull request waiting for ever
    expect(smoke.on.pull_request).not.toHaveProperty('paths-ignore')
    for (const [file, job] of [['ci.yml', 'build-and-test'], ['docs-guard.yml', 'docs-guard'], ['migration-guard.yml', 'migration-guard']] as const) {
      const { name, steps, permissions } = flow(file).jobs[job]
      expect(name, file).toBeUndefined()
      expect(permissions, file).toMatchObject({ checks: 'read', statuses: 'write' })
      const last = steps.at(-1)
      expect(last, file).toMatchObject({ run: 'node scripts/merge-gate.mjs again', env: { SELF: job, RESULT: '${{ job.status }}' } })
      expect(last.if, file).toMatch(/^always\(\).*draft == false/)
    }
    expect(read('release.yml')).toContain(`context="${STATUS}"`)
  })
})
