import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { codeId, notPassed, passedName, TITLE } from '../../../scripts/smoke-night.mjs'

/**
 * #1134, D423: the gate and the nightly script run whole, against a stand-in
 * GitHub, because what can go wrong is in the order things happen: a yellow
 * written over a green, two checks that end together, a night that runs twice.
 */
const root = join(import.meta.dirname, '../../..')
const flow = parse(readFileSync(join(root, '.github/workflows/smoke.yml'), 'utf8'))
type Run = { id: number, name: string, status: string, conclusion: string | null }
let id = 0
const run = (name: string, conclusion: string | null): Run => ({ id: ++id, name, conclusion, status: conclusion ? 'completed' : 'in_progress' })

let server: Server
let dir: string
let gh: {
  pr: { draft: boolean, head: { ref: string }, labels: { name: string }[] }
  files: string[]
  /** What the check runs are at each reading; the last stays */
  checks: Run[][]
  /** The label goes on after this many readings of the pull request */
  labelAfter: number
  said: { state: string, description: string }[]
  artifacts: { name: string, expired: boolean, created_at: string }[]
  jobs: { name: string, status: string, conclusion: string | null }[]
  issues: { number: number, title: string }[]
  written: { path: string, body: Record<string, unknown> }[]
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'gate-'))
  gh = { pr: { draft: false, head: { ref: 'feature/1-x' }, labels: [] }, files: ['server/a.ts'], checks: [[]], labelAfter: Infinity, said: [], artifacts: [], jobs: [], issues: [], written: [] }
  server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x')
    const path = url.pathname.replace('/repos/o/r', '')
    let raw = ''
    req.on('data', d => raw += d).on('end', () => {
      const send = (v: unknown) => res.setHeader('content-type', 'application/json').end(JSON.stringify(v))
      if (req.method === 'POST') {
        const body = JSON.parse(raw)
        if (path.startsWith('/statuses/')) gh.said.push(body)
        else gh.written.push({ path, body })
        return send({ html_url: 'https://github.com/o/r/issues/9' })
      }
      if (path === '/pulls/7') return send(gh.labelAfter-- > 0 ? gh.pr : { ...gh.pr, labels: [{ name: 'smoke' }] })
      if (path === '/pulls/7/files') return send(gh.files.map(filename => ({ filename })))
      if (path === '/commits/abc/check-runs') return send({ check_runs: gh.checks.length > 1 ? gh.checks.shift() : gh.checks[0] })
      if (path === '/actions/artifacts') return send({ artifacts: gh.artifacts.filter(a => a.name === url.searchParams.get('name')) })
      if (path === '/actions/runs/5/jobs') return send({ jobs: gh.jobs })
      if (path === '/issues') return send(gh.issues)
      res.statusCode = 404
      send({})
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
})
afterEach(async () => {
  await new Promise(r => server.close(r))
  rmSync(dir, { recursive: true, force: true })
})

/** Runs a script as its workflow does; gives what it wrote for later jobs */
async function script(file: string, how: string, env: Record<string, string> = {}) {
  const out = join(dir, 'out')
  writeFileSync(out, '')
  await promisify(execFile)('node', [`scripts/${file}`, how], { cwd: root, env: { PATH: process.env.PATH!, GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, GH_TOKEN: 'x', REPO: 'o/r', PR: '7', SHA: 'abc', RUN_URL: 'https://x', RUN_ID: '5', GATE_PAUSE_MS: '5', GITHUB_OUTPUT: out, ...env } })
  return readFileSync(out, 'utf8').trim()
}
const gate = (how: string, env?: Record<string, string>) => script('merge-gate.mjs', how, env)
const states = () => gh.said.map(s => s.state)

describe('a pull request nobody asked the full test for (#1134)', () => {
  it('goes green once CI and the guards have, with no full test', async () => {
    gh.checks = [[run('migration-guard', 'success'), run('build-and-test', 'success'), run('docs-guard', 'success')]]
    expect(await gate('start')).toBe('smoke=false')
    expect(states()).toEqual(['success'])
  })
  it('a green given just before the yellow is given again: GitHub still called that guard unfinished', async () => {
    const rest = [run('migration-guard', 'success'), run('build-and-test', 'success')]
    const ending = [...rest, run('docs-guard', null)]
    gh.checks = [ending, ending, [...rest, run('docs-guard', 'success')]]
    await gate('start')
    expect(states()).toEqual(['pending', 'success'])
  })
  it('leaves it yellow while CI runs, and CI answers when it ends, waiting for a guard that ends with it', async () => {
    gh.checks = [[run('docs-guard', 'success'), run('migration-guard', 'success'), run('build-and-test', null)]]
    await gate('start')
    expect(states()).toEqual(['pending'])
    const ending = [run('docs-guard', null), run('migration-guard', 'success'), run('build-and-test', null)]
    gh.checks = [ending, ending, [run('docs-guard', 'success'), ...ending.slice(1)]]
    await gate('again', { SELF: 'build-and-test', RESULT: 'success' })
    expect(states()).toEqual(['pending', 'success'])
  })
  it('CI started by a draft\'s last push answers when the pull request is ready by then, and says nothing while it isn\'t', async () => {
    gh.checks = [[run('docs-guard', 'success'), run('migration-guard', 'success'), run('build-and-test', null)]]
    gh.pr.draft = true
    await gate('again', { SELF: 'build-and-test', RESULT: 'success' })
    expect(states()).toEqual([])
    gh.pr.draft = false
    await gate('again', { SELF: 'build-and-test', RESULT: 'success' })
    expect(states()).toEqual(['success'])
  })
})

describe('asking for the full test (#1134)', () => {
  it('the label put on while CI waits for a guard is seen: no green over the new yellow', async () => {
    const ending = [run('docs-guard', 'success'), run('migration-guard', null), run('build-and-test', null)]
    gh.checks = [ending, [ending[0]!, run('migration-guard', 'success'), ending[2]!]]
    gh.labelAfter = 1
    await gate('again', { SELF: 'build-and-test', RESULT: 'success' })
    expect(states()).toEqual([])
  })
  it('the label starts it and the status waits; CI ending first says nothing', async () => {
    gh.pr.labels = [{ name: 'smoke' }]
    gh.checks = [[run('docs-guard', 'success'), run('migration-guard', 'success'), run('build-and-test', null), run('build', null)]]
    expect(await gate('start', { ACTION: 'labeled' })).toBe('smoke=true')
    await gate('again', { SELF: 'build-and-test', RESULT: 'success' })
    expect(states()).toEqual(['pending'])
  })
  it('a release has it with no label, and a label coming off never starts it', async () => {
    gh.pr.head.ref = 'release/0.9.0'
    expect(await gate('start', { ACTION: 'opened' })).toBe('smoke=true')
    expect(await gate('start', { ACTION: 'unlabeled' })).toBe('smoke=false')
  })
  it('taking the label off leaves a failed group red', async () => {
    gh.checks = [[run('docs-guard', 'success'), run('migration-guard', 'success'), run('build-and-test', 'success'), run('build', 'success'), run('smoke (admin)', 'failure')]]
    expect(await gate('start', { ACTION: 'unlabeled' })).toBe('smoke=false')
    expect(gh.said).toEqual([expect.objectContaining({ state: 'failure', description: 'Not yet: smoke (admin) failure' })])
  })
  it('only docs: not even with the label', async () => {
    gh.pr.labels = [{ name: 'smoke' }]
    gh.files = ['docs/a.md', 'CLAUDE.md']
    gh.checks = [[run('docs-guard', 'success'), run('migration-guard', 'success')]]
    expect(await gate('start', { ACTION: 'labeled' })).toBe('smoke=false')
    expect(states()).toEqual(['success'])
  })
})

describe('the nightly run (#1134)', () => {
  it('runs for new code and skips code that passed, unless what said so has expired', async () => {
    expect(await script('smoke-night.mjs', 'start', { CODE: 'c1' })).toBe('smoke=true')
    gh.artifacts = [{ name: passedName('c1'), expired: true, created_at: 'x' }, { name: passedName('c2'), expired: false, created_at: 'x' }]
    expect(await script('smoke-night.mjs', 'start', { CODE: 'c1' })).toBe('smoke=true')
    expect(await script('smoke-night.mjs', 'start', { CODE: 'c2' })).toBe('smoke=false')
  })
  it('the same code whatever the docs say; other code, or a file moved, is other', () => {
    const tree = (o: Record<string, string>) => Object.entries(o).map(([f, sha]) => `100644 blob ${sha}\t${f}\0`).join('')
    const now = codeId(tree({ 'docs/a.md': '1', 'README.md': '1', 'server/a.ts': '1' }))
    expect(codeId(tree({ 'docs/b.json': '2', 'README.md': '9', 'server/a.ts': '1' }))).toBe(now)
    expect(codeId(tree({ 'server/a.ts': '2' }))).not.toBe(now)
    expect(codeId(tree({ 'server/b.ts': '1' }))).not.toBe(now)
    expect(() => codeId(tree({ 'docs/a.md': '1' }))).toThrow()
  })
  it('a red night opens one issue naming what failed, and the next red night adds to it', async () => {
    gh.jobs = [{ name: 'gate', status: 'completed', conclusion: 'success' }, { name: 'smoke (admin)', status: 'completed', conclusion: 'failure' }, { name: 'smoke (guest)', status: 'completed', conclusion: 'cancelled' }, { name: 'verdict', status: 'completed', conclusion: 'skipped' }, { name: 'night', status: 'in_progress', conclusion: null }]
    expect(notPassed(gh.jobs)).toEqual(['smoke (admin) (failure)', 'smoke (guest) (cancelled)'])
    await script('smoke-night.mjs', 'finish')
    gh.issues = [{ number: 41, title: TITLE }]
    await script('smoke-night.mjs', 'finish')
    expect(gh.written.map(w => w.path)).toEqual(['/issues', '/issues/41/comments'])
    expect(gh.written[0]!.body).toMatchObject({ title: TITLE, labels: ['bug', 'area:platform'], body: expect.stringContaining('smoke (admin) (failure), smoke (guest) (cancelled)') })
  })
  it('the workflow leaves word under the name the night looks for, only when every group passed', () => {
    for (const job of ['verdict', 'night']) {
      const step = flow.jobs[job].steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/upload-artifact'))
      expect(step.with.name, job).toBe(passedName('${{ needs.gate.outputs.code }}'))
      expect(step.if, job).toBe('needs.smoke.result == \'success\'')
    }
    // Only the nightly job may write issues: a pull request's jobs never hold that token
    for (const [name, job] of Object.entries<{ permissions?: Record<string, string> }>(flow.jobs)) expect(job.permissions?.issues, name).toBe(name === 'night' ? 'write' : undefined)
  })
  it('reads this checkout', () => {
    expect(execFileSync('node', ['scripts/smoke-night.mjs', 'code'], { cwd: root, encoding: 'utf8' })).toMatch(/^[0-9a-f]{20}\n$/)
  })
})
