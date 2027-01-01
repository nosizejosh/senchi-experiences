import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { asked, asksForCi, asksForSmoke, needed, ranOnAnother, readyMissing, smokeGroups, STATUS, verdict } from '../../../scripts/merge-gate.mjs'
import { verdict as guardLine } from '../../../scripts/migration-destructive-guard.mjs'
import { readyLines } from '../../../scripts/security-scan.mjs'

/**
 * The status a merge waits for (#881, D357), what it asks of which pull request,
 * and which events start anything on GitHub (D522, #1395): one name for every
 * check, never green by accident, and no billed minute for a run that only
 * decides not to run.
 */
const root = join(__dirname, '../../..')
const read = (f: string) => readFileSync(join(root, '.github', f), 'utf8')
const flow = (f: string) => parse(read(`workflows/${f}`))
const groups = ['admin', 'guest']
let id = 0
const run = (name: string, conclusion: string | null) => ({ id: ++id, name, conclusion, status: conclusion ? 'completed' : 'queued' })
const ask = (runs: ReturnType<typeof run>[], o: Record<string, unknown> = {}) => verdict({ groups, runs, number: 7, ...o })

describe('what the merge gate asks', () => {
  for (const [who, o] of Object.entries({ 'any pull request': {}, 'a tip': { ci: true }, 'the full test': { ci: true, smoke: true } })) {
    it(`${who}: passes only when every check it needs did`, () => {
      const all = needed({ ci: false, smoke: false, ...o, groups })
      const green = () => all.map(n => run(n, 'success'))
      expect(ask(green(), o).state).toBe('success')
      for (const name of all) {
        expect(ask(green().map(r => r.name === name ? run(name, 'failure') : r), o), name).toMatchObject({ state: 'failure', why: `Not yet: ${name} failure` })
        expect(ask(green().filter(r => r.name !== name), o), name).toMatchObject({ state: 'pending', why: `Waiting for ${name}` })
        // Running again: the old answer no longer counts
        expect(ask([...green(), run(name, null)], o).state, name).toBe('pending')
        expect(ask([...green(), run(name, 'timed_out')], o).state, name).toBe('failure')
        expect(ask([run(name, 'failure'), ...green()], o).state, name).toBe('success')
      }
    })
  }
  it('a tip needs CI, which has the guards in it; any other the docs guard; only the full test its groups', () => {
    expect(needed({ ci: false, smoke: false, groups })).toEqual(['docs-guard'])
    expect(needed({ ci: true, smoke: false, groups })).toEqual(['build-and-test'])
    expect(needed({ ci: true, smoke: true, groups })).toEqual(['build-and-test', 'build', 'smoke (admin)', 'smoke (guest)'])
  })
  it('asked for by label, and always on a release or an urgent fix', () => {
    const pr = (ref: string, ...labels: string[]) => ({ head: { ref }, labels: labels.map(name => ({ name })) })
    const both = (p: ReturnType<typeof pr>) => [asksForCi(p), asksForSmoke(p)]
    expect(both(pr('feature/1-x'))).toEqual([false, false])
    expect(both(pr('feature/1-x', 'chore', 'one-way-door'))).toEqual([false, false])
    expect(both(pr('feature/1-x', 'tip'))).toEqual([true, false])
    expect(both(pr('feature/1-x', 'smoke'))).toEqual([true, true])
    expect(both(pr('release/0.9.0'))).toEqual([true, true])
    expect(both(pr('hotfix/0.9.1'))).toEqual([true, true])
    expect(both(pr('feature/2-release/notes'))).toEqual([false, false])
  })
  it('asked from inside a job GitHub still calls unfinished, goes by how that job went', () => {
    for (const result of ['success', 'failure']) expect(ask([run('docs-guard', null)], { self: { name: 'docs-guard', result } }).state).toBe(result)
  })
  it('the guard ending on a tip leaves the answer to CI', () => {
    expect(ask([run('docs-guard', null)], { ci: true, self: { name: 'docs-guard', result: 'success' } })).toMatchObject({ state: 'pending', why: 'Waiting for build-and-test' })
  })
  it('a skipped run is no answer; a cancelled guard was replaced; a cancelled smoke group is a no', () => {
    expect(ask([run('docs-guard', 'success'), run('docs-guard', 'skipped'), run('build-and-test', 'skipped')]).state).toBe('success')
    expect(ask([run('docs-guard', 'skipped')]).state).toBe('pending')
    expect(ask([run('docs-guard', 'success'), run('docs-guard', 'cancelled')]).state).toBe('pending')
    const green = needed({ ci: true, smoke: true, groups }).map(n => run(n, 'success'))
    expect(ask([...green, run('smoke (admin)', 'cancelled')], { ci: true, smoke: true }).state).toBe('failure')
  })
  it('once CI or the full test has started on a commit it counts: taking the label off hides nothing (#1134)', () => {
    const guard = run('docs-guard', 'success')
    expect(ask([guard, run('build-and-test', 'failure')])).toMatchObject({ state: 'failure', why: 'Not yet: build-and-test failure' })
    expect(ask([guard, run('build-and-test', null)]).state).toBe('pending')
    expect(ask([guard, run('build', 'success'), run('smoke (admin)', 'failure'), run('smoke (guest)', 'success')])).toMatchObject({ state: 'failure', why: 'Not yet: smoke (admin) failure' })
    // A run replaced before it built anything never started (#1245)
    expect(ask([guard, run('build', 'cancelled'), run('smoke (${{ matrix.group }})', 'cancelled')]).state).toBe('success')
  })
  it('only docs changed: no full test, label or not (D68)', () => {
    expect(ask([run('docs-guard', 'success')], { docs: true })).toMatchObject({ state: 'success', why: expect.stringContaining('Only docs') })
    expect(ask([run('build-and-test', 'success')], { docs: true, ci: true, smoke: true }).state).toBe('success')
  })
  it('Dependabot\'s is asked for the label, since nobody ran anything on it here', () => {
    expect(ask([run('docs-guard', 'success')], { label: true })).toMatchObject({ state: 'failure', why: 'Not yet: it needs CI: add the label tip' })
  })
  it('says what it asks: no for a Proof without ready.mjs, whatever the checks say', () => {
    const v = ask([run('docs-guard', 'success')], { missing: ['lint'] })
    expect(v).toEqual({ state: 'failure', why: 'Not yet: Proof must show `node scripts/ready.mjs 7` green (not there: lint)' })
    expect(ask([run('build-and-test', 'success')], { ci: true, missing: ['lint'] }).state).toBe('failure')
    expect(asked({ docs: false, ci: false, smoke: false, proof: true })).toMatch(/the docs guard; a Proof that shows `node scripts\/ready\.mjs` green/)
    expect(asked({ docs: false, ci: true, smoke: false, proof: true })).toMatch(/CI, with the guards in it; a Proof/)
    expect(asked({ docs: false, ci: true, smoke: true, proof: false })).toMatch(/CI, with the guards in it; the full smoke test$/)
  })
})

describe('a Proof that shows ready.mjs green', () => {
  const LINES = ['`npm run test:run`: Test Files 314 passed (314), Tests 5464 passed (5464)', '`npm run lint`: 76 problems (0 errors, 76 warnings)', '`npm run db:generate`: No schema changes', 'migration guard: no migration changes', 'secret scan of this branch\'s commits: none found, and 1 it can\'t tell, to look at: a.ts 3', '`node scripts/type-slips.mjs`: 286 type errors, ceiling 286', 'docs guard: passed', 'trial merge with develop: no clashes', 'trial merge with the 5 other open pull requests: clashes with #8 (a.ts)']
  const body = (lines: string[], command = '`node scripts/ready.mjs 7` on ff3607de') => `## Proof\n\n- Commands run, with their result lines: ${command}\n${lines.map(l => `  - ${l}`).join('\n')}\n- Red first: with develop's code, Tests 3 failed | 6 passed\n- Screenshots: no UI change\n`
  const but = (from: string, to: string) => body(LINES.map(l => l.replace(from, to)))

  it('takes its lines as it prints them; a failure under Red first is not one', () => {
    expect(readyMissing(body(LINES), 7)).toEqual([])
  })
  it('names each line that is missing or red', () => {
    expect(readyMissing(but('Tests 5464 passed (5464)', 'Tests 2 failed | 5462 passed (5464)'), 7)).toEqual(['the unit suite'])
    expect(readyMissing(but('(0 errors', '(10 errors'), 7)).toEqual(['lint'])
    expect(readyMissing(but('No schema changes', 'the schema and the newest snapshot differ (undone again here)'), 7)).toEqual(['db:generate'])
    expect(readyMissing(but('type errors, ceiling', 'type errors, over the ceiling of'), 7)).toEqual(['the types'])
    expect(readyMissing(but('docs guard: passed', 'docs guard: failed'), 7)).toEqual(['the docs guard'])
    expect(readyMissing(but('develop: no clashes', 'develop: clashes in a.ts'), 7)).toEqual(['the trial merge'])
    // A file that can't load fails the suite with every test passed, and too many warnings fail lint with no error
    expect(readyMissing(but('Test Files 314 passed', 'Test Files 1 failed | 313 passed'), 7)).toEqual(['the unit suite'])
    expect([readyMissing(body(LINES), 7, 76), readyMissing(body(LINES), 7, 75)]).toEqual([[], ['lint']])
    expect(readyMissing(but('guard: no migration changes', 'guard: destructive statement in supabase/migrations/0002_b.sql'), 7)).toEqual(['the migration guard'])
    for (const ok of ['1 new or changed migration, no destructive statement', 'destructive statement in supabase/migrations/0002_b.sql, allowed by `destructive-migration-approved`']) expect(readyMissing(but('no migration changes', ok), 7), ok).toEqual([])
    for (const red of ['secret scan of this branch\'s commits: 1 found', 'secret scan: it didn\'t run']) expect(readyMissing(but('secret scan of this branch\'s commits: none found', red), 7), red).toEqual(['the secret scan'])
    expect(readyMissing(body([]), 7)).toHaveLength(8)
  })
  it('wants the command, for this pull request', () => {
    for (const b of [null, '', '## Summary\n\nnode scripts/ready.mjs 7', body(LINES, '`node scripts/ready.mjs 71`'), body(LINES, '`npm run test:run`')]) expect(readyMissing(b, 7)).toEqual(['the command'])
  })
  it('says when it ran on another commit, and refuses nothing for it', () => {
    expect(ranOnAnother(body(LINES), 'ff3607de12345678')).toBeNull()
    expect(ranOnAnother(body(LINES), 'aa3607de12345678')).toBe('ff3607de')
    expect(ranOnAnother(null, 'aa')).toBeNull()
    expect(ask([run('docs-guard', 'success')], { older: 'ff3607de' })).toMatchObject({ state: 'success', why: expect.stringContaining('run on an older commit (ff3607de)') })
  })
  it('reads the words ready.mjs writes: change them there and here together', () => {
    const script = readFileSync(join(root, 'scripts/ready.mjs'), 'utf8')
    for (const words of ['- Commands run, with their result lines: \\`node scripts/ready.mjs ${number}\\`', '/^\\s*(Test Files|Tests)\\s+\\d/', "'0 problems'", "'No schema changes'", 'type errors, (?:over the ceiling of|ceiling)', "docs guard: ${d.status === 0 ? 'passed'", "trial merge with ${base}: ${withBase.length ? `clashes in ${withBase.join(', ')}` : 'no clashes'}"]) expect(script, words).toContain(words)
    expect(guardLine({ files: ['a.sql'], bad: [] }, false).line).toBe('migration guard: 1 new or changed migration, no destructive statement')
    expect(readyLines({ scans: { secrets: { findings: [] }, code: { findings: [] }, dependencies: { findings: [] } } })[0].line).toBe('secret scan of this branch\'s commits: none found')
  })
})

type Event = { action: string, draft?: boolean, labels?: string[], ref?: string, label?: string, base?: boolean }
/** A workflow expression, worked out as GitHub would for this event */
function evaluate(expression: string, { action, draft = false, labels = [], ref = 'feature/1-x', label, base }: Event) {
  const github = { event: { action, changes: base ? { base: {} } : {}, label: { name: label ?? null }, pull_request: { draft, number: 7 } }, head_ref: ref, run_id: 99, workflow: 'W' }
  return new Function('github', 'names', 'contains', 'startsWith', 'fromJSON', 'format', `return (${expression.replaceAll('github.event.pull_request.labels.*.name', 'names')})`)(
    github, labels, (a: string[], b: string) => a.includes(b), (a: string, b: string) => a.startsWith(b), JSON.parse, (f: string, v: unknown) => f.replace('{0}', String(v)))
}
const filled = (template: string, e: Event) => template.replace(/\$\{\{ (.+?) \}\}/g, (_, x) => String(evaluate(x, e)))

describe('what starts on GitHub (D522)', () => {
  const FIRST = { 'docs-guard.yml': 'docs-guard', 'ci.yml': 'build-and-test', 'smoke.yml': 'build' }
  const starts = (e: Event) => Object.entries(FIRST).filter(([f, job]) => {
    const { on, jobs } = flow(f)
    return on.pull_request.types.includes(e.action) && Boolean(evaluate(jobs[job].if, e))
  }).map(([, job]) => job)
  const CASES: [string, Event, string[]][] = [
    ['a draft opened', { action: 'opened', draft: true }, []],
    ['a push to a draft', { action: 'synchronize', draft: true }, []],
    ['a push to a draft tip', { action: 'synchronize', draft: true, labels: ['tip', 'smoke'] }, []],
    ['a push to a draft release', { action: 'synchronize', draft: true, ref: 'release/1.0.0' }, []],
    ['marked ready', { action: 'ready_for_review' }, ['docs-guard']],
    ['opened ready', { action: 'opened' }, ['docs-guard']],
    ['a push after ready', { action: 'synchronize' }, []],
    ['another label', { action: 'labeled', label: 'one-way-door', labels: ['one-way-door'] }, []],
    ['the label tip', { action: 'labeled', label: 'tip', labels: ['tip'] }, ['build-and-test']],
    ['another label on a tip', { action: 'labeled', label: 'chore', labels: ['tip', 'smoke', 'chore'] }, []],
    ['a push to a tip', { action: 'synchronize', labels: ['tip'] }, ['build-and-test']],
    ['a tip marked ready', { action: 'ready_for_review', labels: ['tip'] }, ['build-and-test']],
    ['the label smoke', { action: 'labeled', label: 'smoke', labels: ['smoke'] }, ['build-and-test', 'build']],
    ['a push with the label smoke', { action: 'synchronize', labels: ['smoke'] }, ['build-and-test', 'build']],
    ['a label coming off', { action: 'unlabeled', label: 'smoke' }, []],
    ['a description edited', { action: 'edited' }, []],
    ['a tip\'s description edited', { action: 'edited', labels: ['tip'] }, []],
    ['pointed at another base', { action: 'edited', base: true }, ['docs-guard']],
    ['a draft pointed at another base', { action: 'edited', base: true, draft: true }, []],
    ['a tip pointed at another base', { action: 'edited', base: true, labels: ['tip'] }, ['build-and-test']],
    ['a release marked ready', { action: 'ready_for_review', ref: 'release/1.0.0' }, ['build-and-test', 'build']],
    ['a push to a ready hotfix', { action: 'synchronize', ref: 'hotfix/1.0.1' }, ['build-and-test', 'build']]
  ]
  it.each(CASES)('%s', (_, e, jobs) => {
    expect(starts(e)).toEqual(jobs)
    // A run that will only be skipped never cancels one that is going; two that run do replace each other (#434)
    for (const [f, job] of Object.entries(FIRST)) {
      const { on, concurrency } = flow(f)
      if (on.pull_request.types.includes(e.action)) expect(filled(concurrency.group, e).endsWith('-skipped-99'), `${f} ${filled(concurrency.group, e)}`).toBe(Boolean(e.draft) || (e.action === 'labeled' && !jobs.includes(job)) || (e.action === 'edited' && !e.base))
    }
  })
  it('the workflows and the gate ask the same question', () => {
    for (const labels of [[], ['tip'], ['smoke'], ['chore']]) for (const ref of ['feature/1-x', 'release/1.0.0', 'hotfix/1.0.1']) {
      const pr = { head: { ref }, labels: labels.map(name => ({ name })) }
      const e = { action: 'ready_for_review', labels, ref }
      expect(starts(e), `${ref} ${labels}`).toEqual([asksForCi(pr) ? 'build-and-test' : 'docs-guard', ...(asksForSmoke(pr) ? ['build'] : [])])
    }
  })
  it('nothing of the three starts on a push to a branch or at night, and the database only for a migration or the seeds', () => {
    for (const f of Object.keys(FIRST)) expect(Object.keys(flow(f).on), f).toEqual(['pull_request'])
    expect(flow('migrate.yml').on.push).toEqual({ branches: ['develop', 'master'], paths: ['supabase/**', 'seeds/**', 'scripts/seed-catalogue.mjs'] })
    expect(existsSync(join(root, '.github/workflows/migration-guard.yml'))).toBe(false)
  })
  it('a skipped build skips the rest of the full test, its answer too', () => {
    const { build, smoke, verdict: last, ...others } = flow('smoke.yml').jobs
    expect(Object.keys(others)).toEqual([])
    expect(build.needs).toBeUndefined()
    expect([smoke.needs, smoke.if]).toEqual(['build', undefined])
    expect([last.needs, last.if]).toEqual([['build', 'smoke'], 'always() && needs.build.result != \'skipped\''])
    expect(last.steps.at(-1).run).toBe('node scripts/merge-gate.mjs finish')
  })
  it('only docs changed: the full test is filtered out, and CI stops after the guards (D68)', () => {
    expect(flow('smoke.yml').on.pull_request['paths-ignore']).toEqual(['docs/**', '**/*.md'])
    // Filtered out, CI or the guards would never answer, and the status would never come
    for (const f of ['ci.yml', 'docs-guard.yml']) expect(flow(f).on.pull_request, f).not.toHaveProperty('paths-ignore')
    const steps = flow('ci.yml').jobs['build-and-test'].steps
    const guards = steps.findIndex((s: { uses?: string }) => s.uses === './.github/actions/guards')
    expect(steps[guards - 1]).toMatchObject({ id: 'start', run: 'node scripts/merge-gate.mjs start' })
    for (const s of steps.slice(guards + 1, -1)) expect(s.if, s.name ?? s.uses).toBe('steps.start.outputs.docs != \'true\'')
  })
})

describe('the workflows as the gate reads them', () => {
  it('reads their own names, and both that can end last answer', () => {
    const smoke = flow('smoke.yml')
    expect(smokeGroups(read('workflows/smoke.yml'))).toEqual(smoke.jobs.smoke.strategy.matrix.group)
    expect(smoke.jobs.smoke.name).toBe('smoke (${{ matrix.group }})')
    for (const [file, job] of [['ci.yml', 'build-and-test'], ['docs-guard.yml', 'docs-guard']] as const) {
      const { name, steps, permissions } = flow(file).jobs[job]
      expect(name, file).toBeUndefined()
      expect(permissions, file).toMatchObject({ checks: 'read', statuses: 'write' })
      expect(steps[0].with['fetch-depth'], file).toBe(0)
      expect(steps.at(-1), file).toMatchObject({ if: 'always()', run: 'node scripts/merge-gate.mjs again', env: { SELF: job, RESULT: '${{ job.status }}' } })
    }
    expect(read('workflows/release.yml')).toContain(`context="${STATUS}"`)
  })
  it('only the guards\' own job can write a label; CI runs every dependency\'s code and can\'t', () => {
    const guards = (f: string, job: string) => flow(f).jobs[job].steps.find((s: { uses?: string }) => s.uses === './.github/actions/guards').with.label
    expect([guards('docs-guard.yml', 'docs-guard'), guards('ci.yml', 'build-and-test')]).toEqual(['true', undefined])
    for (const f of ['ci.yml', 'smoke.yml']) for (const [name, job] of Object.entries<{ permissions?: Record<string, string> }>(flow(f).jobs)) {
      // Said for every job: one that says nothing gets whatever the repository's setting is
      const may = job.permissions ?? flow(f).permissions
      expect(may?.contents, `${f} ${name}`).toBe('read')
      expect(Object.keys(may).filter(k => may[k] === 'write'), `${f} ${name}`).toEqual(job.permissions ? ['statuses'] : [])
    }
    expect(flow('ci.yml').jobs['build-and-test'].steps[0].with['persist-credentials']).toBe(false)
  })
  it('each guard says its piece when the one before it failed, and the migration guard only when supabase/ changed', () => {
    const steps = parse(read('actions/guards/action.yml')).runs.steps as { name: string, run: string, if?: string }[]
    // The base as it is now, so a re-run after pointing it elsewhere checks the right one
    expect(read('actions/guards/action.yml')).not.toMatch(/event\.pull_request\.base/)
    for (const s of steps.slice(2)) expect(s.if, s.name).toMatch(/^\(?success\(\) \|\| failure\(\)/)
    const migration = steps.filter(s => /migration-(journal|destructive)-guard/.test(s.run))
    expect(migration).toHaveLength(2)
    for (const s of migration) expect(s.if).toContain('steps.migrations.outputs.changed == \'true\'')
  })
})
