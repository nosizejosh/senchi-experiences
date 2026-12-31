// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { foldUnreleased } from '../../../layers/shared/shared/utils/unreleased'
import { parseRetestLine, parseTestPlan, retestBlocks } from '../../../layers/testlab/shared/utils/testPlanMd'

/** The master test plan (#484, D156): docs/test-plans/<area>.md */
const dir = join(__dirname, '../../../docs/test-plans')
const files = readdirSync(dir).filter(f => f.endsWith('.md') && f !== 'README.md').sort()
const parsed = files.map(f => ({ file: f, area: f.replace(/\.md$/, ''), ...parseTestPlan(readFileSync(join(dir, f), 'utf8'), f) }))

const ok = `# Senchi test plan: smoke

Intro.

## 0. Test data

### 0. Set up the accounts · 10 min · sysadmin
**Steps:** Two accounts.

## A. Opening

Signed out.

### A1. Open the page · 5 min · guest
**Steps:** Open \`/x\`.

**Expected:** It opens.
- and lists three things

### A2. An old test · retired
Replaced by A3.

### A3. Open it again · 3 min · backoffice
**Steps:** Reload.
**Expected:** The same.
`

describe('the test plan format (#484, D156)', () => {
  it('reads the plan, its sections and tests, steps and expected', () => {
    const { plan, errors } = parseTestPlan(ok)
    expect(errors).toEqual([])
    expect(plan.name).toBe('Senchi test plan: smoke')
    expect(plan.intro).toBe('Intro.')
    expect(plan.sections.map(s => [s.letter, s.name, s.intro, s.tests.length])).toEqual([['0', 'Test data', '', 1], ['A', 'Opening', 'Signed out.', 3]])
    expect(plan.tests.map(t => [t.number, t.title, t.minutes, t.access, t.retired])).toEqual([
      ['0', 'Set up the accounts', 10, 'sysadmin', false], ['A1', 'Open the page', 5, 'guest', false], ['A2', 'An old test', 0, 'guest', true], ['A3', 'Open it again', 3, 'backoffice', false]
    ])
    expect(plan.tests[1]).toMatchObject({ steps: 'Open `/x`.', expected: 'It opens.\n- and lists three things' })
    expect(plan.tests[0]!.expected).toBe('')
  })

  it('checks numbers, minutes, access, steps and expected', () => {
    const bad = ok
      .replace('### A1. Open the page · 5 min · guest', '### B1. Open the page · 5 minutes · partner')
      .replace('### A3. Open it again · 3 min · backoffice\n**Steps:** Reload.\n**Expected:** The same.', '### A2. Again · 3 min · guest\nReload.')
    const { errors } = parseTestPlan(bad, 'x.md')
    expect(errors).toEqual([
      'x.md line 14: test number "B1" should start with its section, like A1',
      'x.md line 14: B1 ends with its access: guest, backoffice or sysadmin',
      'x.md line 14: B1 gives its minutes as "· 5 min ·", from 1 to 240',
      'x.md line 23: A2 is used twice (also line 20)',
      'x.md line 23: A2 starts with "**Steps:**"'
    ])
  })

  it('needs an expected result outside section 0, and sections in order', () => {
    const { errors } = parseTestPlan(ok.replace('**Expected:** It opens.\n- and lists three things', '').replace('## 0. Test data', '## B. Late'), 'x.md')
    expect(errors).toContain('x.md line 10: section A comes after B; keep sections in order')
    expect(errors).toContain('x.md line 14: A1 needs "**Expected:**" with the exact result')
    expect(errors).toContain('x.md line 7: test number "0" should start with its section, like B1')
  })

  it('reads Retest lines by file or by plan name', () => {
    const plans = [{ area: 'guest-booking', name: 'Senchi test plan: guest booking', sections: ['0', 'A', 'B', 'G'] }]
    expect(parseRetestLine('- [Senchi test plan: guest booking](test-plans/guest-booking.md): new G; changed B', plans)).toEqual({ area: 'guest-booking', sections: [{ letter: 'G', isNew: true }, { letter: 'B', isNew: false }] })
    expect(parseRetestLine('- [Senchi test plan: guest booking](https://claude.ai/artifact/x): A, G (new)', plans)).toEqual({ area: 'guest-booking', sections: [{ letter: 'A', isNew: false }, { letter: 'G', isNew: true }] })
    expect(parseRetestLine('- [Senchi test plan: planner](https://x): A', plans)).toBeNull()
    expect(retestBlocks('# x\n\n## Unreleased\n\n**Retest**\n- a: A\n\n**Platform**\n- not this\n\n## 0.2.0 — 20 Dec 2026 — S\n\n**Retest**\n- b: B\n')).toEqual([
      { version: 'Unreleased', date: null, lines: ['- a: A'] }, { version: '0.2.0', date: '20 Dec 2026', lines: ['- b: B'] }
    ])
  })
})

describe('docs/test-plans (#484, D156)', () => {
  it('has the plans, and no CSVs (D156)', () => {
    expect(files.length).toBeGreaterThan(0)
    expect(readdirSync(dir).filter(f => f.endsWith('.csv'))).toEqual([])
  })

  it.each(parsed.map(p => [p.file, p]))('%s follows the format', (_f, p) => {
    expect(p.errors).toEqual([])
    expect(p.plan.name).toMatch(/^Senchi test plan: \S/)
    expect(p.plan.sections[0]?.letter).toBe('0')
  })

  it('gives every plan its own name (the name is the key in the Test Lab)', () => {
    const names = parsed.map(p => p.plan.name)
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
  })

  it('never reuses a number or renames a plan: docs/test-plans/numbers.json keeps every number, the retired ones and the name', () => {
    const known = JSON.parse(readFileSync(join(dir, 'numbers.json'), 'utf8')) as Record<string, { name: string, numbers: string[], retired: string[] }>
    const problems: string[] = []
    for (const p of parsed) {
      const k = known[p.area]
      if (!k) { problems.push(`${p.file} is new; run node scripts/test-plan-numbers.mjs`); continue }
      if (k.name !== p.plan.name) problems.push(`${p.file}: the plan is "${k.name}" in the Test Lab; its name is its key, so keep it`)
      const inFile = new Map(p.plan.tests.map(t => [t.number, t]))
      for (const n of k.numbers) if (!inFile.has(n)) problems.push(`${p.file}: ${n} was published; keep it as "### ${n}. Title · retired" rather than removing or reusing it`)
      for (const n of k.retired) if (inFile.get(n) && !inFile.get(n)!.retired) problems.push(`${p.file}: ${n} was retired; a new test takes the next number in its section`)
      for (const n of inFile.keys()) if (!k.numbers.includes(n)) problems.push(`${p.file}: ${n} is new; run node scripts/test-plan-numbers.mjs`)
      for (const t of p.plan.tests) if (t.retired && !k.retired.includes(t.number)) problems.push(`${p.file}: ${t.number} is newly retired; run node scripts/test-plan-numbers.mjs`)
    }
    for (const area of Object.keys(known)) if (!parsed.some(p => p.area === area)) problems.push(`numbers.json names ${area}, which has no file; keep the file`)
    expect(problems).toEqual([])
  })

  it('names each plan once in numbers.json: JSON keeps only the last of two, so a merge that repeats one hides what the others say', () => {
    const areas = [...readFileSync(join(dir, 'numbers.json'), 'utf8').matchAll(/^ {2}"([^"]+)": \{/gm)].map(m => m[1])
    expect(areas.length).toBe(parsed.length)
    expect(areas.filter((a, i) => areas.indexOf(a) !== i)).toEqual([])
  })

  it('names only sections that exist in the Retest lines of docs/unreleased/', () => {
    const plans = parsed.map(p => ({ area: p.area, name: p.plan.name, sections: p.plan.sections.map(s => s.letter) }))
    const old = join(dir, '../unreleased.md')
    const md = foldUnreleased(existsSync(old) ? readFileSync(old, 'utf8') : '', readdirSync(join(dir, '../unreleased')).map(file => ({ file, md: readFileSync(join(dir, '../unreleased', file), 'utf8') })))
    const problems: string[] = []
    for (const block of retestBlocks(md)) {
      for (const line of block.lines) {
        const file = line.match(/test-plans\/([a-z0-9-]+)\.md/)?.[1]
        if (!file) continue
        const r = parseRetestLine(line, plans)
        if (!r) problems.push(`${line}: no docs/test-plans/${file}.md`)
        else if (!r.sections.length) problems.push(`${line}: names no section of ${file}`)
      }
    }
    expect(problems).toEqual([])
  })
})
