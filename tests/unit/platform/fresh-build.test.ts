/**
 * #442 (D138): the check scripts refuse to run against a build older than the
 * source, and every *-check.mjs asks.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs helper without types
import { newestSource, staleBuildMessage } from '../../../scripts/lib/fresh-build.mjs'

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

describe('stale build guard (#442)', () => {
  it('names the newest source file when the build is older', () => {
    const dir = project('2026-12-15T10:00:00Z', { 'server/a.ts': '2026-12-15T09:00:00Z', 'layers/booking/server/listWeek.ts': '2026-12-15T11:00:00Z' })
    expect(staleBuildMessage('http://localhost:3000', dir)).toBe('the build is older than layers/booking/server/listWeek.ts: run npm run build')
  })

  it('passes a build newer than every source file', () => {
    const dir = project('2026-12-15T12:00:00Z', { 'server/a.ts': '2026-12-15T09:00:00Z', 'app/b.vue': '2026-12-15T11:00:00Z' })
    expect(staleBuildMessage('http://localhost:3000', dir)).toBeNull()
  })

  it('ignores docs and tests, and anything that is not localhost or has no build', () => {
    const dir = project('2026-12-15T10:00:00Z', { 'server/a.ts': '2026-12-15T09:00:00Z', 'layers/x/README.md': '2026-12-15T11:00:00Z', 'layers/x/tests/y.ts': '2026-12-15T11:00:00Z' })
    expect(newestSource(dir).path).toBe('server/a.ts')
    expect(staleBuildMessage('http://localhost:3000', dir)).toBeNull()
    const stale = project('2026-12-15T10:00:00Z', { 'server/a.ts': '2026-12-15T11:00:00Z' })
    expect(staleBuildMessage('https://staging.example.com', stale)).toBeNull()
    expect(staleBuildMessage('http://localhost:3000', mkdtempSync(join(tmpdir(), 'nobuild-')))).toBeNull()
  })

  it('every check script calls it', () => {
    const dir = join(__dirname, '../../../scripts')
    const missing = readdirSync(dir).filter(n => n.endsWith('-check.mjs') && !/requireFreshBuild\(/.test(readFileSync(join(dir, n), 'utf8')))
    expect(missing).toEqual([])
  })
})
