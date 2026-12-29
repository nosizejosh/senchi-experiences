import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { asksForSmoke, docsOnly, needed, smokeGroups, STATUS, verdict, waitsFor } from '../../../scripts/merge-gate.mjs'

/** The status a merge waits for (#881): one name for every check, and never green by accident */
const read = (f: string) => readFileSync(join(__dirname, '../../../.github/workflows', f), 'utf8')
const flow = (f: string) => parse(read(f))
const groups = ['admin', 'guest']
let id = 0
const run = (name: string, conclusion: string | null) => ({ id: ++id, name, conclusion, status: conclusion ? 'completed' : 'queued' })
/** A code pull request whose full smoke test was asked for, unless a test says otherwise */
const all = needed({ docs: false, smoke: true, groups })
const green = () => all.map(n => run(n, 'success'))
const ask = (runs: ReturnType<typeof run>[], o: { docs?: boolean, smoke?: boolean, self?: { name: string, result: string } } = {}) => verdict({ docs: false, smoke: true, groups, runs, ...o })

describe('the merge gate', () => {
  it('passes only when every check did', () => {
    expect(ask(green()).state).toBe('success')
    for (const name of all) {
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

  // #1134, D423: the full test runs only where it is asked for, and the gate still answers for the rest
  const quick = () => ['docs-guard', 'migration-guard', 'build-and-test'].map(n => run(n, 'success'))
  it('asked for by the label, and always on a release or an urgent fix', () => {
    const pr = (ref: string, ...labels: string[]) => ({ head: { ref }, labels: labels.map(name => ({ name })) })
    expect(asksForSmoke(pr('feature/1-x'))).toBe(false)
    expect(asksForSmoke(pr('feature/1-x', 'chore', 'one-way-door'))).toBe(false)
    expect(asksForSmoke(pr('feature/1-x', 'smoke'))).toBe(true)
    expect(asksForSmoke(pr('release/0.9.0'))).toBe(true)
    expect(asksForSmoke(pr('hotfix/0.9.1'))).toBe(true)
    expect(asksForSmoke(pr('feature/2-release/notes'))).toBe(false)
  })
  it('not asked for: CI and the guards answer, and each of them still counts', () => {
    const skipped = [run('build', 'skipped'), run('smoke (${{ matrix.group }})', 'skipped')]
    expect(ask([...skipped, ...quick()], { smoke: false })).toMatchObject({ state: 'success', why: expect.stringContaining('label smoke') })
    for (const name of ['docs-guard', 'migration-guard', 'build-and-test']) {
      expect(ask(quick().filter(r => r.name !== name), { smoke: false }), name).toMatchObject({ state: 'pending', waiting: [name] })
      expect(ask([...quick(), run(name, 'failure')], { smoke: false }).state, name).toBe('failure')
    }
  })
  it('a run replaced before it built anything never started: its cancelled build isn\'t a no (seen on #1245)', () => {
    const replaced = [run('build', 'cancelled'), run('smoke (${{ matrix.group }})', 'cancelled')]
    expect(ask([...replaced, run('build', 'skipped'), ...quick()], { smoke: false }).state).toBe('success')
    // Asked for, it is
    expect(ask([...quick(), run('build', 'cancelled')]).state).toBe('failure')
  })
  it('asked for: nothing is green until every group has passed', () => {
    expect(ask(quick()).state).toBe('pending')
    expect(ask([...quick(), run('build', null)]).state).toBe('pending')
  })
  it('once it has started on a commit it counts, label or not: taking the label off hides nothing', () => {
    expect(ask([...quick(), run('build', 'success'), run('smoke (admin)', 'failure'), run('smoke (guest)', 'success')], { smoke: false })).toMatchObject({ state: 'failure', why: 'Not yet: smoke (admin) failure' })
    expect(ask([...quick(), run('build', 'success'), run('smoke (admin)', null)], { smoke: false }).state).toBe('pending')
    // Stopped by hand or out of time is still no answer
    expect(ask([...green(), run('smoke (admin)', 'cancelled')], { smoke: false }).state).toBe('failure')
  })
  it('two checks that end together never both leave it to the other', () => {
    const names = ['docs-guard', 'migration-guard', 'build-and-test']
    for (const a of names) for (const b of names) if (a !== b) expect([waitsFor(a, [b]), waitsFor(b, [a])].filter(Boolean), `${a}, ${b}`).toHaveLength(1)
    // The smoke test answers for itself, long after
    for (const a of names) expect(waitsFor(a, ['smoke (admin)'])).toBe(false)
    expect(waitsFor('build-and-test', ['docs-guard', 'smoke (admin)'])).toBe(false)
    expect(waitsFor('build-and-test', [])).toBe(false)
  })
  it('the workflow starts the full test only when the gate says so, and not again for another label', () => {
    const { on, jobs, concurrency } = flow('smoke.yml')
    expect(Object.keys(on).sort()).toEqual(['pull_request', 'schedule'])
    expect(on.pull_request.types).toEqual(expect.arrayContaining(['labeled', 'unlabeled', 'ready_for_review']))
    expect(jobs.build.if).toBe('needs.gate.outputs.smoke == \'true\'')
    // A gate that failed before it could say must be answered for, or an older green would stand
    expect(jobs.verdict.if).toContain('needs.gate.result == \'failure\'')
    // Word for the night is never in the answer's way
    const upload = jobs.verdict.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/upload-artifact'))
    expect(upload['continue-on-error']).toBe(true)
    // Another label must not start it, nor cancel the one that is going
    expect(jobs.gate.if).toContain('github.event.label.name == \'smoke\'')
    expect(concurrency.group).toContain('github.run_id')
    expect(read('smoke.yml')).toMatch(/ACTION: \$\{\{ github\.event\.action \}\}/)
  })

  it('reads the workflows\' own names, and each that can run by itself answers again', () => {
    const smoke = flow('smoke.yml')
    expect(smokeGroups(read('smoke.yml'))).toEqual(smoke.jobs.smoke.strategy.matrix.group)
    expect(smoke.jobs.smoke.name).toBe('smoke (${{ matrix.group }})')
    for (const last of ['verdict', 'night']) {
      expect([smoke.jobs[last].needs].flat().sort(), last).toEqual(['build', 'gate', 'smoke'])
      expect(smoke.jobs[last].if, last).toMatch(/^always\(\)/)
    }
    // A path filter on the workflow would leave a docs pull request waiting for ever
    expect(smoke.on.pull_request).not.toHaveProperty('paths-ignore')
    for (const [file, job] of [['ci.yml', 'build-and-test'], ['docs-guard.yml', 'docs-guard'], ['migration-guard.yml', 'migration-guard']] as const) {
      const { name, steps, permissions } = flow(file).jobs[job]
      expect(name, file).toBeUndefined()
      expect(permissions, file).toMatchObject({ checks: 'read', statuses: 'write' })
      const last = steps.at(-1)
      expect(last, file).toMatchObject({ run: 'node scripts/merge-gate.mjs again', env: { SELF: job, RESULT: '${{ job.status }}' } })
      // Never from the event's own draft flag: CI started by a draft's last push can end after it is marked ready, and
      // nothing else would answer (#1134). The script asks GitHub whether it is a draft now
      expect(last.if, file).toBe('always() && github.event_name == \'pull_request\'')
    }
    expect(read('release.yml')).toContain(`context="${STATUS}"`)
  })
})
