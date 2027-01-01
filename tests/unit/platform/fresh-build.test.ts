/**
 * #442 (D138): the check scripts refuse to run against a build older than the
 * source, and every *-check.mjs asks.
 */
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain .mjs helper without types
import { newestSource, staleBuildMessage } from '../../../scripts/lib/fresh-build.mjs'
import { readBuildStamp } from '../../../server/utils/buildStamp'

const at = (p: string, iso: string) => utimesSync(p, new Date(iso), new Date(iso))
function project(builtIso: string, sources: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'fresh-'))
  mkdirSync(join(dir, '.output'))
  writeFileSync(join(dir, '.output/nitro.json'), JSON.stringify({ date: builtIso }))
  for (const [rel, iso] of Object.entries(sources)) {
    const p = join(dir, rel)
    mkdirSync(join(p, '..'), { recursive: true })
    writeFileSync(p, 'x')
    at(p, iso)
  }
  return dir
}

/** A server in a process of its own, as the app is: the guard waits for its answer without letting this one run */
const servers: ChildProcess[] = []
function serving(status: number, body: object): Promise<string> {
  const code = `const s = require('node:http').createServer((q, r) => { r.writeHead(q.url === '/api/health' ? ${status} : 404, { 'content-type': 'application/json' }); r.end(${JSON.stringify(JSON.stringify(body))}) }); s.listen(0, () => console.log(s.address().port))`
  const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] })
  servers.push(child)
  return new Promise(resolve => child.stdout!.once('data', d => resolve(`http://localhost:${String(d).trim()}`)))
}
afterAll(() => { for (const s of servers) s.kill() })

/** A localhost address with nothing listening on it */
const nothingHere = await new Promise<string>((resolve) => {
  const s = createServer().listen(0, () => {
    const { port } = s.address() as AddressInfo
    s.close(() => resolve(`http://localhost:${port}`))
  })
})

/** Something listening that hangs up without an answer */
function hangingUp(): Promise<string> {
  const child = spawn(process.execPath, ['-e', 'const s = require(\'node:net\').createServer(c => c.destroy()); s.listen(0, () => console.log(s.address().port))'], { stdio: ['ignore', 'pipe', 'inherit'] })
  servers.push(child)
  return new Promise(resolve => child.stdout!.once('data', d => resolve(`http://localhost:${String(d).trim()}`)))
}

describe('a server that still runs an older build (#1362)', () => {
  const fresh = () => project('2026-12-15T12:00:00.000Z', { 'server/a.ts': '2026-12-15T09:00:00Z' })

  it('is refused when its build is older than .output', async () => {
    const url = await serving(200, { ok: true, built: '2026-12-15T10:00:00.000Z' })
    expect(staleBuildMessage(url, fresh())).toBe(`the server on ${url} runs the build of 2026-12-15T10:00:00.000Z, older than .output (2026-12-15T12:00:00.000Z): restart it`)
  })

  it('is refused when it doesn\'t say which build it runs: it was started before it could', async () => {
    const url = await serving(200, { ok: true, commit: 'unknown' })
    expect(staleBuildMessage(url, fresh())).toBe(`the server on ${url} doesn't say which build it runs, so it was built before .output: restart it`)
  })

  it('is refused when its health check breaks, as a server does once its files are built over', async () => {
    const url = await serving(500, { statusCode: 500 })
    expect(staleBuildMessage(url, fresh())).toBe(`the server on ${url} answers /api/health with 500: restart it`)
  })

  it('is refused when something is listening and gives no answer', async () => {
    const url = await hangingUp()
    expect(staleBuildMessage(url, fresh())).toMatch(new RegExp(`^the server on ${url} didn't answer /api/health \\(.+\\): restart it$`))
  })

  it('passes with nothing listening: the check starts its own', () => {
    expect(staleBuildMessage(nothingHere, fresh())).toBeNull()
  })

  it('passes on .output\'s build or a newer one, one that can\'t tell, and anything that isn\'t the app', async () => {
    for (const body of [{ ok: true, built: '2026-12-15T12:00:00.000Z' }, { ok: true, built: '2026-12-15T13:00:00.000Z' }, { ok: true, built: null }, { hello: 'world' }]) {
      expect(staleBuildMessage(await serving(200, body), fresh()), JSON.stringify(body)).toBeNull()
    }
  })
})

describe('the server says which build it runs (#1362)', () => {
  it('keeps the date it read as it started, through a rebuild under it', async () => {
    const dir = project('2026-12-15T12:00:00.000Z', {})
    const argv = process.argv[1]!
    process.argv[1] = join(dir, '.output/server/index.mjs')
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
    try {
      const { buildStamp } = await import('../../../server/plugins/build-stamp')
      writeFileSync(join(dir, '.output/nitro.json'), JSON.stringify({ date: '2026-12-16T12:00:00.000Z' }))
      expect(buildStamp()).toBe('2026-12-15T12:00:00.000Z')
    }
    finally {
      process.argv[1] = argv
      vi.unstubAllGlobals()
    }
  })

  it('reads the date beside the server it was started from, and says nothing without one', () => {
    const dir = project('2026-12-15T12:00:00.000Z', {})
    expect(readBuildStamp(join(dir, '.output/server/index.mjs'))).toBe('2026-12-15T12:00:00.000Z')
    expect(readBuildStamp(join(dir, 'nowhere/server/index.mjs'))).toBeNull()
    expect(readBuildStamp(undefined)).toBeNull()
  })
})

describe('stale build guard (#442)', () => {
  it('names the newest source file when the build is older', () => {
    const dir = project('2026-12-15T10:00:00Z', { 'server/a.ts': '2026-12-15T09:00:00Z', 'layers/booking/server/listWeek.ts': '2026-12-15T11:00:00Z' })
    expect(staleBuildMessage(nothingHere, dir)).toBe('the build is older than layers/booking/server/listWeek.ts: run npm run build')
  })

  it('passes a build newer than every source file', () => {
    const dir = project('2026-12-15T12:00:00Z', { 'server/a.ts': '2026-12-15T09:00:00Z', 'app/b.vue': '2026-12-15T11:00:00Z' })
    expect(staleBuildMessage(nothingHere, dir)).toBeNull()
  })

  it('ignores docs and tests, and anything that is not localhost or has no build', () => {
    const dir = project('2026-12-15T10:00:00Z', { 'server/a.ts': '2026-12-15T09:00:00Z', 'layers/x/README.md': '2026-12-15T11:00:00Z', 'layers/x/tests/y.ts': '2026-12-15T11:00:00Z' })
    expect(newestSource(dir).path).toBe('server/a.ts')
    expect(staleBuildMessage(nothingHere, dir)).toBeNull()
    const stale = project('2026-12-15T10:00:00Z', { 'server/a.ts': '2026-12-15T11:00:00Z' })
    expect(staleBuildMessage('https://staging.example.com', stale)).toBeNull()
    expect(staleBuildMessage(nothingHere, mkdtempSync(join(tmpdir(), 'nobuild-')))).toBeNull()
  })

  it('every check script calls it', () => {
    const dir = join(__dirname, '../../../scripts')
    // And the two that test a running server without the name
    const checks = [...readdirSync(dir).filter(n => n.endsWith('-check.mjs')), 'ui-sweep.mjs', 'api-cross-tenant.mjs']
    const missing = checks.filter(n => !/requireFreshBuild\(/.test(readFileSync(join(dir, n), 'utf8')))
    expect(missing).toEqual([])
  })

  it('a check that starts its own server asks that address first: an old one may still hold the port (#1362)', () => {
    const dir = join(__dirname, '../../../scripts')
    const starters = [...readdirSync(dir).filter(n => n.endsWith('-check.mjs')), 'lib/signup-server.mjs']
      .map(n => [n, readFileSync(join(dir, n), 'utf8')] as const)
      .filter(([, s]) => /spawn\(process\.execPath, \[[^\]]*index\.mjs/.test(s))
    expect(starters.map(([n]) => n)).toContain('lib/signup-server.mjs')
    const late = starters.filter(([, s]) => {
      const asks = s.indexOf('requireFreshBuild(H)')
      return asks < 0 || asks > s.search(/spawn\(process\.execPath/)
    })
    expect(late.map(([n]) => n)).toEqual([])
  })
})
