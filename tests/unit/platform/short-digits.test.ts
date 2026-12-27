/**
 * A check that says "this number isn't in the answer" looks for all of it (#1054, #1047).
 * Three or four digits turn up inside a random id or offer code by chance: 024 in one run in
 * a thousand, 555 in up to 7%. Look for seven digits or more, or take the ids out first with
 * `withoutIds()` (scripts/lib/money-test.mjs).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { withoutIds } from '../../../scripts/lib/money-test.mjs'

const dir = join(__dirname, '../../../scripts')
// A decimal point is in no id, so a coordinate is let through
const few = (s: string) => /^[\d\s,]+$/.test(s) && s.replace(/\D/g, '').length < 7 && /\d{2}/.test(s)

/** The short numbers a line says are absent from a text that may hold ids */
export function shortDigits(line: string): string[] {
  const out: string[] = []
  for (const [, where, what] of line.matchAll(/!([\w$.?()[\]]+)\.includes\('([^']+)'\)/g)) if (few(what!) && !where!.startsWith('withoutIds(')) out.push(what!)
  for (const [, pattern, where] of line.matchAll(/!\/((?:[^/\\\n]|\\.)+)\/[a-z]*\.test\((\w+)/g)) {
    if (where === 'withoutIds') continue
    out.push(...pattern!.split('|').filter(p => few(p.replaceAll(/\\s|\?/g, ''))))
  }
  return out
}

describe('short numbers looked for in a whole answer', () => {
  it('sees them in includes() and in a pattern, and lets a whole number, words and what is there through', () => {
    expect(shortDigits(`check(!r.text.includes('555'), 'x')`)).toEqual(['555'])
    expect(shortDigits(`check(ok && !/024|0000007|Promo guest/.test(audit), 'x')`)).toEqual(['024'])
    expect(shortDigits(`check(!JSON.stringify(r.json).includes('024'), 'x')`)).toEqual(['024'])
    expect(shortDigits(`check(!/555\\s?0199|24 000 0012/.test(await p.content()), 'x')`)).toEqual([])
    expect(shortDigits(`check(!withoutIds(r.text).includes('0177') && !/777/.test(withoutIds(audit)), 'x')`)).toEqual([])
    expect(shortDigits(`check(/GH₵20,000/.test(r.text) && r.text.includes('500') && !/KL ?590/.test(r.text), 'x')`)).toEqual([])
  })
  it('no check script does', () => {
    const found = readdirSync(dir).filter(f => f.endsWith('.mjs')).flatMap(f => readFileSync(join(dir, f), 'utf8').split('\n').flatMap((l, i) => shortDigits(l).map(d => `scripts/${f}:${i + 1}: "${d}"`)))
    expect(found, 'look for the whole number, or look in withoutIds(text)').toEqual([])
  })
  it('withoutIds takes out ids and what else it is told, and nothing a guest typed', () => {
    const id = '01a2b908-0247-72bf-9e79-cac3b522024a'
    expect(withoutIds(`{"id":"${id}","code":"TESTF024D1","phone":"024 000 0007"}`, 'TESTF024D1')).toBe('{"id":"<id>","code":"<id>","phone":"024 000 0007"}')
  })
})
