import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { inlineSpans, ruleConstants, scanRules } from '../../../scripts/lib/rule-numbers.mjs'

/**
 * Business rules are settings (D267, #650): no new number a business could
 * want different may be written into server or shared code unless
 * docs/code/55-business-rules.md lists it (as a setting, a rule still to
 * move, a fixed guarantee or a technical limit), and no file may gain a span
 * of time written inline.
 */
const DOC = 'docs/code/55-business-rules.md'
const doc = readFileSync(DOC, 'utf8')
const rows = doc.split('\n').filter(l => l.startsWith('|'))
type Found = { file: string, line: number, name: string }
const { constants, spans } = scanRules() as { constants: Found[], spans: Record<string, number> }

describe('every business-rule number is listed (#650, D267)', () => {
  it('finds the rules it should', () => {
    const names = constants.map(c => `${c.file} ${c.name}`)
    expect(names).toContain('layers/booking/shared/utils/bookingRules.ts BOOKING_DEFAULTS')
    expect(names).toContain('layers/catalogue/shared/utils/cancellation.ts LAUNCH_TERMS')
    expect(names).toContain('layers/concierge/shared/utils/concierge.ts CONCIERGE_LIMITS')
    expect(spans['layers/booking/shared/utils/partner.ts']).toBe(3)
  })

  it('each UPPER_CASE number in server and shared code has a row naming it and its file', () => {
    const missing = constants.filter(c => !rows.some(r => r.includes(`\`${c.name}\``) && r.includes(c.file)))
    expect(missing.map(c => `${c.file}:${c.line} ${c.name}: a number in code that ${DOC} doesn't list. A business rule is a setting (D267): add it to a settings group; if it is a fixed guarantee or technical, add its row there with why.`)).toEqual([])
  })

  it('no file writes more spans of time inline than the doc allows', () => {
    const allowed = Object.fromEntries(rows.map(r => /^\| `([^`]+)` \| (\d+) \|/.exec(r)).filter(Boolean).map(m => [m![1], Number(m![2])]))
    const over = Object.entries(spans).filter(([f, n]) => n > (allowed[f] ?? 0))
    expect(over.map(([f, n]) => `${f}: ${n} spans of time written inline, ${DOC} allows ${allowed[f] ?? 0}. Make a business rule a setting (D267); name a technical one as a constant and list it.`)).toEqual([])
  })
})

describe('the scanner', () => {
  it('counts numbers, not words, patterns or functions', () => {
    const text = [
      'export const HOLD = 15',
      "const NAME = 'Room 101'",
      'const RE = /^[a-z0-9]{2,80}$/',
      'export const PICK = (n: number) => n * 2',
      'export const TIERS = [',
      "  { days: 14, label: 'two weeks' }",
      ']',
      "export const KINDS = ['a', 'b'] as const",
      'const OPEN = sql`select 1 from x where y > (select 2)`',
      '// const OLD = 3'
    ].join('\n')
    expect(ruleConstants('f.ts', text).map((c: Found) => c.name)).toEqual(['HOLD', 'TIERS'])
  })
  it('counts spans of time in code and SQL, not in comments', () => {
    expect(inlineSpans("const a = 4 * HOUR\nsql`now() - interval '3 days'`\n// 9 * HOUR\n/* 2 * 60_000 */\nconst b = 10 * 60_000")).toBe(3)
  })
})
