/**
 * Four ways a check script failed with nothing wrong, each a fixed pattern.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(__dirname, '../../../scripts')
const scripts = ['', 'lib/'].flatMap(sub => readdirSync(join(dir, sub)).filter(f => f.endsWith('.mjs')).map(f => sub + f))
const read = (f: string) => readFileSync(join(dir, f), 'utf8')

/** Fewer than seven digits looked for in a whole answer or page: ids hold them by chance */
export const fewDigits = (code: string) => [...code.matchAll(/(?:\.text|\.content\(\)\)?|JSON\.stringify\((?:[^()]|\([^()]*\))*\))\.includes\((['"`])([\d ]+)\1\)/g)]
  .map(m => m[2]!).filter(s => s.replaceAll(' ', '').length >= 2 && s.replaceAll(' ', '').length < 7)

/** Rows read back by how old they are, which the run before this one also made */
export const readsByAge = (code: string) => [...code.matchAll(/SELECT[^`]*?\b\w+_at\s*>=?\s*now\(\)\s*-\s*interval/g)].map(m => m[0])

/** A date moved by months with JavaScript's own sum: 31 December and six months is 1 July there, and 30 June in the app and in Postgres */
export const rollsOver = (code: string) => [...code.matchAll(/\.set(?:UTC)?Month\([^\n;]*/g)].map(m => m[0])

/** A wait for a server to stop with no end to it: when nothing stops it, the whole group runs to its limit and says nothing */
export const waitsForEver = (code: string) => [...code.matchAll(/await new Promise\(\(?\w+\)?\s*=>\s*[\w.]+\.once\('exit'[^\n]*/g)].map(m => m[0])

describe('checks that fail by chance', () => {
  it('knows a few digits in a whole answer (#1047)', () => {
    expect(fewDigits("!r.text.includes('0177') && !JSON.stringify(r.json).includes('024') && !(await page.content()).includes('555')")).toEqual(['0177', '024', '555'])
    expect(fewDigits("!r.text.includes('240000094') && !r.text.includes('555 0177') && !message.includes('0177')")).toEqual([])
  })

  it('no script looks for fewer than seven digits in one (#1047: 3 to 7% of runs failed)', () => {
    expect(scripts.flatMap(f => fewDigits(read(f)).map(d => `${f}: '${d}'. Look for the whole number that was typed`))).toEqual([])
  })

  it('guest-data-check reads the log from when it started, so it passes twice running (#1238)', () => {
    expect(readsByAge("`SELECT a FROM audit_log WHERE created_at > now() - interval '10 minutes'`")).toHaveLength(1)
    expect(readsByAge("`DELETE FROM x WHERE forgotten_at > now() - interval '30 minutes'`")).toEqual([])
    expect(readsByAge(read('guest-data-check.mjs'))).toEqual([])
  })

  it('no script adds months with setMonth, which fails at a month\'s end (#1308, #1309)', () => {
    expect(rollsOver('const d = new Date(); d.setUTCMonth(d.getUTCMonth() + 6)')).toHaveLength(1)
    expect(scripts.flatMap(f => rollsOver(read(f)).map(x => `${f}: ${x}. Ask Postgres: (day + interval '6 months')::date`))).toEqual([])
  })

  it('no script waits without end for a server to stop (#1400: 14 silent minutes, and the group was cut off)', () => {
    expect(waitsForEver("await new Promise(resolve => server.once('exit', resolve))")).toHaveLength(1)
    expect(waitsForEver("const exited = new Promise(resolve => server.once('exit', resolve))")).toEqual([])
    expect(scripts.flatMap(f => waitsForEver(read(f)).map(x => `${f}: ${x}. Use waitFor() with a ceilingMs, and say what never came`))).toEqual([])
  })
})
