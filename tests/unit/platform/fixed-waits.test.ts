/**
 * Fixed waits in the check scripts only go down (#850), as the lint ceiling
 * does (#262). A fixed wait is a flake on a slow runner and lost time on a
 * fast one (#797, #805, #823). Wait for what the next line reads instead:
 * `waitFor()` for a row, a refund, a message; `runJob()` for one of the
 * server's jobs (scripts/lib/money-test.mjs). One may stay where nothing can
 * be observed (the server keeps its settings 15 seconds; a sign-in's window),
 * with a comment saying so.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(__dirname, '../../../scripts')
const FIXED = /\bsleep\(|new Promise\(\s*\(?\w*\)?\s*=>\s*setTimeout\(|\.waitForTimeout\(/g
export const fixedWaits = (code: string) => (code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').match(FIXED) ?? []).length
/** The scripts and what they import, as the names fixed-waits.json uses */
const scripts = ['', 'lib/'].flatMap(sub => readdirSync(join(dir, sub)).filter(f => f.endsWith('.mjs')).map(f => sub + f))
const most = JSON.parse(readFileSync(join(dir, 'lib/fixed-waits.json'), 'utf8')) as Record<string, number>

describe('fixed waits in scripts/ (#850)', () => {
  it('counts each way of writing one, and not a comment', () => {
    expect(fixedWaits('await sleep(500)\nawait new Promise(r => setTimeout(r, 500))\nawait page.waitForTimeout(500)\n// sleep(1)\n/* sleep(2) */')).toBe(3)
    expect(fixedWaits('await waitFor(read, ok, { everyMs: 500 })\nawait runJob(db, boss, \'x\')\nsetTimeout(stop, 9)')).toBe(0)
  })

  it('no script waits with an async test in the page: Playwright takes its promise for a yes and goes straight on (#980)', () => {
    const early = (code: string) => /\.waitForFunction\(\s*async\b/.test(code)
    expect([early('page.waitForFunction(async u => u)'), early('page.waitForFunction(u => u)')]).toEqual([true, false])
    expect(scripts.filter(f => early(readFileSync(join(dir, f), 'utf8')))).toEqual([])
  })

  it('no script has more than it had', () => {
    expect(scripts).toContain('lib/scout-phone.mjs')
    const risen = scripts.map(f => ({ f, n: fixedWaits(readFileSync(join(dir, f), 'utf8')), max: most[f] ?? 0 })).filter(x => x.n > x.max)
      .map(x => `scripts/${x.f}: ${x.n} fixed waits, at most ${x.max}. Use waitFor() or runJob() from lib/money-test.mjs; if nothing can be observed, say why beside it and raise its number in scripts/lib/fixed-waits.json`)
    expect(risen).toEqual([])
  })
})
