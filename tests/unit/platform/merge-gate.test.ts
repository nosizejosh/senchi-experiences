import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { docsOnly, needed, nightly, smokeGroups, STATUS, verdict, wantsSmoke } from '../../../scripts/merge-gate.mjs'

/** The status a merge waits for (#881): one name for every check, and never green by accident */
const read = (f: string) => readFileSync(join(__dirname, '../../../.github/workflows', f), 'utf8')
const flow = (f: string) => parse(read(f))
const groups = ['admin', 'guest']
let id = 0
const run = (name: string, conclusion: string | null) => ({ id: ++id, name, conclusion, status: conclusion ? 'completed' : 'queued' })
const green = () => needed(false, groups).map(n => run(n, 'success'))
const ask = (runs: ReturnType<typeof run>[], o: { docs?: boolean, smoke?: boolean, self?: { name: string, result: string } } = {}) => verdict({ docs: false, groups, runs, ...o })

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
    expect([smoke.jobs.verdict.needs].flat().sort()).toEqual(Object.keys(smoke.jobs).filter(j => !['verdict', 'morning'].includes(j)).sort())
    expect(smoke.jobs.verdict.if).toMatch(/^always\(\)/)
    // A path filter on the workflow would leave a docs pull request waiting for ever
    expect(smoke.on.pull_request).not.toHaveProperty('paths-ignore')
    for (const [file, job] of [['ci.yml', 'build-and-test'], ['docs-guard.yml', 'docs-guard'], ['migration-guard.yml', 'migration-guard']] as const) {
      const { name, steps, permissions } = flow(file).jobs[job]
      expect(name, file).toBeUndefined()
      expect(permissions, file).toMatchObject({ checks: 'read', statuses: 'write' })
      const last = steps.at(-1)
      expect(last, file).toMatchObject({ run: 'node scripts/merge-gate.mjs again', env: { SELF: job, RESULT: '${{ job.status }}' } })
      // Not `draft == false`: one marked ready while CI runs would never get its answer (D423)
      expect(last.if, file).toBe('always() && github.event_name == \'pull_request\'')
    }
    expect(read('release.yml')).toContain(`context="${STATUS}"`)
  })
})

/** D423: the full smoke test once per chain, on releases and at night */
describe('a pull request that doesn\'t ask for the smoke test', () => {
  const light = () => needed(false, groups, false).map(n => run(n, 'success'))
  it('is asked for by its label, or by a release or an urgent fix', () => {
    const pr = { labels: ['chore'], head: 'feature/1-x', base: 'develop' }
    expect(wantsSmoke(pr)).toBe(false)
    expect(wantsSmoke({ ...pr, labels: ['chore', 'smoke'] })).toBe(true)
    expect(wantsSmoke({ ...pr, head: 'release/0.8.0', base: 'master' })).toBe(true)
    expect(wantsSmoke({ ...pr, head: 'hotfix/0.8.1' })).toBe(true)
    expect(wantsSmoke({ ...pr, base: 'master' })).toBe(true)
    expect(wantsSmoke({ ...pr, head: 'feature/2-release/x', labels: ['smoke-later'] })).toBe(false)
  })
  it('passes on CI and the guards, each of them needed', () => {
    expect(needed(false, groups, false)).toEqual(['docs-guard', 'migration-guard', 'build-and-test'])
    expect(ask([...light(), run('build', 'skipped'), run('smoke', 'skipped')], { smoke: false }).state).toBe('success')
    for (const name of needed(false, groups, false)) {
      expect(ask(light().filter(r => r.name !== name), { smoke: false }), name).toMatchObject({ state: 'pending', waiting: [name] })
      expect(ask([...light(), run(name, 'failure')], { smoke: false }).state, name).toBe('failure')
    }
  })
  it('a labelled one waits for the smoke test, however green the rest is', () => {
    expect(ask(light(), { smoke: true })).toMatchObject({ state: 'pending', waiting: ['build', 'smoke (admin)', 'smoke (guest)'] })
  })
  it('a smoke group that failed on this commit counts after the label is taken off; one that was stopped doesn\'t', () => {
    expect(ask([...light(), run('smoke (guest)', 'failure')], { smoke: false })).toMatchObject({ state: 'failure', why: 'Not yet: smoke (guest) failure' })
    expect(ask([...light(), run('smoke (guest)', 'timed_out')], { smoke: false }).state).toBe('failure')
    expect(ask([...light(), run('smoke (guest)', 'failure'), run('smoke (guest)', 'success')], { smoke: false }).state).toBe('success')
    expect(ask([...light(), run('smoke (guest)', 'cancelled')], { smoke: false }).state).toBe('success')
  })
  it('the workflow runs the smoke test only when the gate says so, and another label neither starts nor cancels one', () => {
    const smoke = flow('smoke.yml')
    expect(smoke.on.pull_request.types).toEqual(expect.arrayContaining(['ready_for_review', 'labeled', 'unlabeled']))
    expect(smoke.jobs.build.if).toBe('needs.gate.outputs.smoke == \'true\'')
    expect([smoke.jobs.smoke.needs].flat()).toContain('build')
    expect(smoke.jobs.gate.if).toContain('github.event.label.name == \'smoke\'')
    expect(smoke.concurrency.group).toContain('github.event.label.name != \'smoke\') && \'label\'')
  })
})

describe('the smoke test at night', () => {
  const passed = () => ['build', 'smoke (admin)', 'smoke (guest)'].map(n => run(n, 'success'))
  const tonight = (on: Record<string, ReturnType<typeof run>[]>, commits: { sha: string, branch?: string, same?: boolean }[], files: Record<string, string[]> = {}) =>
    nightly({ commits, groups, runsOf: async (sha: string) => on[sha] ?? [], changed: (sha: string) => files[sha] ?? [] })

  it('runs when no merge it can see has passed', async () => {
    expect(await tonight({}, [{ sha: 'b' }, { sha: 'a' }])).toMatchObject({ run: true })
  })
  it('skips a night when develop hasn\'t moved since the last run, green or red', async () => {
    expect(await tonight({ b: passed() }, [{ sha: 'b' }])).toMatchObject({ run: false })
    expect(await tonight({ b: [...passed(), run('smoke (guest)', 'failure')] }, [{ sha: 'b' }])).toMatchObject({ run: false })
  })
  it('skips when the chain\'s top passed and merging it left exactly its code', async () => {
    expect(await tonight({ top: passed() }, [{ sha: 'b', branch: 'top', same: true }])).toMatchObject({ run: false })
    expect(await tonight({ top: passed() }, [{ sha: 'b', branch: 'top', same: false }])).toMatchObject({ run: true })
  })
  it('since code that passed: skips for docs alone, runs for anything else', async () => {
    const commits = [{ sha: 'c', branch: 'docs', same: false }, { sha: 'b', branch: 'top', same: true }]
    expect(await tonight({ top: passed() }, commits, { b: ['docs/a.md', 'CLAUDE.md'] })).toMatchObject({ run: false })
    expect(await tonight({ top: passed() }, commits, { b: ['docs/a.md', 'server/a.ts'] })).toMatchObject({ run: true })
  })
  it('a run that failed on an older merge is no pass: it looks further back', async () => {
    const commits = [{ sha: 'c' }, { sha: 'b' }, { sha: 'a' }]
    expect(await tonight({ b: [...passed(), run('smoke (admin)', 'failure')], a: passed() }, commits, { a: ['server/a.ts'], b: ['docs/a.md'] })).toMatchObject({ run: true })
  })
  it('opens an issue when it fails, and only the schedule does', () => {
    const { morning } = flow('smoke.yml').jobs
    expect(morning.if).toMatch(/^always\(\) && github\.event_name == 'schedule'/)
    expect(morning.permissions).toMatchObject({ issues: 'write' })
    expect(morning.steps.at(-1).run).toBe('node scripts/merge-gate.mjs morning')
  })
})
