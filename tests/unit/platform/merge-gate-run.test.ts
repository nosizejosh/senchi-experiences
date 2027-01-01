import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

/**
 * #1134, #1395, D522: the gate runs whole, against a stand-in GitHub, because
 * what can go wrong is in the order things happen: a green given while CI that
 * was just asked for has yet to start, or a label put on as a check ends.
 */
const root = join(import.meta.dirname, '../../..')
type Run = { id: number, name: string, status: string, conclusion: string | null }
let id = 0
const run = (name: string, conclusion: string | null): Run => ({ id: ++id, name, conclusion, status: conclusion ? 'completed' : 'in_progress' })
const PROOF = `## Proof

- Commands run, with their result lines: \`node scripts/ready.mjs 7\` on ff3607de
  - \`npm run test:run\`: Test Files 314 passed (314), Tests 5464 passed (5464)
  - \`npm run lint\`: 76 problems (0 errors, 76 warnings)
  - \`npm run db:generate\`: No schema changes
  - migration guard: no migration changes
  - secret scan of this branch's commits: none found
  - \`node scripts/type-slips.mjs\`: 286 type errors, ceiling 286
  - docs guard: passed
  - trial merge with develop: no clashes
`

let server: Server
let dir: string
let gh: {
  pr: { number: number, draft: boolean, head: { ref: string }, labels: { name: string }[], body: string | null, user: { login: string } }
  files: string[]
  /** What the check runs are at each reading; the last stays */
  checks: Run[][]
  said: { state: string, description: string, context: string }[]
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'gate-'))
  gh = { pr: { number: 7, draft: false, head: { ref: 'feature/1-x' }, labels: [], body: PROOF, user: { login: 'nosizejosh' } }, files: ['server/a.ts'], checks: [[]], said: [] }
  server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname.replace('/repos/o/r', '')
    let raw = ''
    req.on('data', d => raw += d).on('end', () => {
      const send = (v: unknown) => res.setHeader('content-type', 'application/json').end(JSON.stringify(v))
      if (req.method === 'POST' && path === '/statuses/abc') {
        gh.said.push(JSON.parse(raw))
        return send({})
      }
      if (path === '/pulls/7') return send(gh.pr)
      if (path === '/pulls/7/files') return send(gh.files.map((f) => { const [filename, previous_filename] = f.split(' from '); return { filename, previous_filename } }))
      if (path === '/commits/abc/check-runs') return send({ check_runs: gh.checks.length > 1 ? gh.checks.shift() : gh.checks[0] })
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

/** Runs the gate as its workflow does; gives its exit code, log and what it wrote for later steps */
async function gate(how: string, self?: string, result = 'success') {
  const out = join(dir, 'out')
  writeFileSync(out, '')
  const env = { PATH: process.env.PATH!, GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, GH_TOKEN: 'x', REPO: 'o/r', PR: '7', SHA: 'abc', RUN_URL: 'https://x', GATE_PAUSE_MS: '5', GITHUB_OUTPUT: out, ...(self ? { SELF: self, RESULT: result } : {}) }
  const { code, stdout } = await promisify(execFile)('node', ['scripts/merge-gate.mjs', how], { cwd: root, env }).then(r => ({ code: 0, stdout: r.stdout }), e => ({ code: e.code as number, stdout: e.stdout as string }))
  return { code, log: stdout, wrote: readFileSync(out, 'utf8').trim() }
}
const states = () => gh.said.map(s => s.state)
const label = (...names: string[]) => { gh.pr.labels = names.map(name => ({ name })) }

describe('a pull request that isn\'t a tip (D522)', () => {
  it('goes green on the guards and a Proof that shows ready.mjs green, and the log says what was asked', async () => {
    gh.checks = [[run('docs-guard', null)]]
    const { log } = await gate('again', 'docs-guard')
    expect(gh.said).toEqual([expect.objectContaining({ state: 'success', context: 'All checks passed', description: 'The guards passed, and Proof shows ready.mjs green, run on an older commit (ff3607de)' })])
    expect(log).toContain('Asked of this pull request (D522): the docs guard; a Proof that shows `node scripts/ready.mjs` green')
  })
  it('goes red without it, saying what is missing in the 140 letters GitHub shows', async () => {
    gh.pr.body = '## Proof\n\n- Commands run, with their result lines: `npm run test:run`: 5464 passed\n'
    gh.checks = [[run('docs-guard', null)]]
    await gate('again', 'docs-guard')
    expect(gh.said).toEqual([expect.objectContaining({ state: 'failure', description: 'Not yet: Proof must show `node scripts/ready.mjs 7` green (not there: the command)' })])
    gh.pr.body = null
    await gate('again', 'docs-guard', 'failure')
    expect(gh.said[1]!.description).toMatch(/^Not yet: docs-guard failure; Proof must show/)
    expect(gh.said[1]!.description.length).toBeLessThanOrEqual(140)
  })
  it('only docs changed: the guards alone', async () => {
    gh.files = ['docs/a.md', 'CLAUDE.md']
    gh.pr.body = null
    await gate('again', 'docs-guard')
    expect(states()).toEqual(['success'])
  })
  it('a code file moved into docs is no docs-only change', async () => {
    gh.files = ['docs/a.md from server/a.ts']
    gh.pr.body = null
    await gate('again', 'docs-guard')
    expect(states()).toEqual(['failure'])
  })
  it('a draft by then gets no status', async () => {
    gh.pr.draft = true
    for (const how of ['start', 'again', 'finish']) await gate(how, 'docs-guard')
    expect(states()).toEqual([])
  })
  it('Dependabot\'s is asked for the label, and goes green on CI with no Proof', async () => {
    gh.pr = { ...gh.pr, body: 'Bumps x', user: { login: 'dependabot[bot]' }, head: { ref: 'dependabot/npm/x' } }
    await gate('again', 'docs-guard')
    label('tip')
    await gate('again', 'build-and-test')
    expect(gh.said.map(s => s.description)).toEqual(['Not yet: it needs CI: add the label tip', 'CI and the guards passed'])
  })
})

describe('a tip, and the full test (D522)', () => {
  it('turns yellow as CI starts, over the green from before the label, and CI answers', async () => {
    label('tip')
    gh.checks = [[run('docs-guard', 'success'), run('build-and-test', null)]]
    expect((await gate('start')).wrote).toBe('docs=false')
    await gate('again', 'build-and-test')
    expect(gh.said.map(s => s.description)).toEqual(['CI is running, about 7 minutes', 'CI and the guards passed'])
    await gate('again', 'build-and-test', 'failure')
    expect(states()).toEqual(['pending', 'success', 'failure'])
  })
  it('asks a tip for its Proof too', async () => {
    label('tip')
    gh.pr.body = PROOF.replace('docs guard: passed', 'docs guard: failed')
    await gate('again', 'build-and-test')
    expect(gh.said[0]!.description).toContain('(not there: the docs guard)')
  })
  it('the label put on as the guards end is seen: no green before CI has started', async () => {
    label('tip')
    gh.checks = [[run('docs-guard', null)]]
    await gate('again', 'docs-guard')
    expect(states()).toEqual([])
  })
  it('with the full test asked for, CI ending says nothing and the full test\'s last job answers', async () => {
    label('smoke')
    const groups = JSON.parse(`["${readFileSync(join(root, '.github/workflows/smoke.yml'), 'utf8').match(/^ +group: \[([^\]]+)\]/m)![1]!.split(', ').join('","')}"]`) as string[]
    const full = () => [run('build', 'success'), ...groups.map(g => run(`smoke (${g})`, 'success'))]
    gh.checks = [[run('build-and-test', null), run('build', null)]]
    await gate('start')
    await gate('again', 'build-and-test')
    expect(gh.said.map(s => s.description)).toEqual(['CI and the full smoke test are running, about 25 minutes'])
    // CI still going as the last group ends: it is waited for
    gh.checks = [[run('build-and-test', null), ...full()], [run('build-and-test', 'success'), ...full()]]
    expect((await gate('finish')).code).toBe(0)
    gh.checks = [[run('build-and-test', 'success'), ...full(), run('smoke (admin)', 'failure')]]
    expect((await gate('finish')).code).toBe(1)
    expect(states()).toEqual(['pending', 'success', 'failure'])
  })
  it('CI that never answers is said, not left yellow', async () => {
    label('smoke')
    expect((await gate('finish')).code).toBe(1)
    expect(states()).toEqual(['failure'])
  })
  it('a release has both with no label, and runs all that ready.mjs does, so its Proof needs no such lines', async () => {
    gh.pr.head.ref = 'release/0.9.0'
    gh.pr.body = null
    await gate('start')
    await gate('again', 'build-and-test')
    expect(gh.said.map(s => s.description)).toEqual(['CI and the full smoke test are running, about 25 minutes'])
  })
  it('only docs changed: CI is told so, and its guards answer', async () => {
    label('tip', 'smoke')
    gh.files = ['docs/a.md']
    expect((await gate('start')).wrote).toBe('docs=true')
    await gate('again', 'build-and-test')
    expect(states()).toEqual(['pending', 'success'])
  })
})
