/**
 * The master test plan (#484, D156): one Markdown file per area in
 * docs/test-plans/, read by the Test Lab from the deployed files.
 *
 *   # Senchi test plan: booking and payment   ← the plan's name (its key: don't rename)
 *   Intro, any Markdown.
 *   ## 0. Test data                            ← set-up; its tests need only Steps
 *   ## A. Booking a day                        ← a section: 0, or letters A … AZ
 *   Section intro, any Markdown.
 *   ### A1. Short title · 5 min · guest        ← number, title, minutes, access
 *   **Steps:** what to do, with the test data.
 *   **Expected:** the exact result.
 *   ### A2. An old test · retired              ← kept so its number is never used again
 *
 * Numbers start with their section (A1, AB12; 0 or 01 in section 0) and are
 * unique within the file. Access is guest, backoffice or sysadmin (sysadmin
 * tests stay with Josh). Pure functions, shared by the server's sync, the
 * pages and the unit test that checks every file (tests/unit/testlab).
 */
export type TestAccess = 'guest' | 'backoffice' | 'sysadmin'

export interface PlanTest {
  section: string
  number: string
  title: string
  /** Standard time; pay counts at most 1.5 times this (D64). 0 when retired */
  minutes: number
  access: TestAccess
  retired: boolean
  /** Markdown */
  steps: string
  /** Markdown; may be empty for a set-up test in section 0 */
  expected: string
  /** Order in the file */
  sortOrder: number
}
export interface PlanSection { letter: string, name: string, intro: string, tests: PlanTest[] }
export interface ParsedPlan { name: string, intro: string, sections: PlanSection[], tests: PlanTest[] }
export interface PlanParseResult { plan: ParsedPlan, errors: string[] }

const ACCESS = new Set<TestAccess>(['guest', 'backoffice', 'sysadmin'])
export const MAX_MINUTES = 240
const SECTION_HEADING = /^## (0|[A-Z]{1,2})\. (\S.*)$/
const TEST_HEADING = /^### (\S+?)\. (.+)$/
const STEPS = /^\*\*Steps:\*\*\s?/
const EXPECTED = /^\*\*Expected:\*\*\s?/

/** Is this number right for its section? A1, AB12, A3b; 0, 01 or 02 in section 0 */
export function numberFits(section: string, number: string) {
  return section === '0' ? /^0\d{0,2}$/.test(number) : new RegExp(`^${section}\\d{1,3}[a-z]?$`).test(number)
}

/** Sections in plan order: 0, A … Z, AA … AZ */
export const sectionOrder = (a: string, b: string) => (a === '0' ? -1 : b === '0' ? 1 : a.length - b.length || a.localeCompare(b))

const trimBlock = (lines: string[]) => lines.join('\n').replace(/^\s*\n/, '').trimEnd()

export function parseTestPlan(md: string, file = 'plan'): PlanParseResult {
  const errors: string[] = []
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const plan: ParsedPlan = { name: '', intro: '', sections: [], tests: [] }
  const at = (i: number) => `${file} line ${i + 1}`
  const seen = new Map<string, number>()

  let i = 0
  while (i < lines.length && !lines[i]!.trim()) i++
  const h1 = lines[i]?.match(/^# (\S.*)$/)
  if (!h1) errors.push(`${at(i)}: start with the plan's name as "# Senchi test plan: <area>"`)
  else { plan.name = h1[1]!.trim(); i++ }

  let intro: string[] = []
  let section: PlanSection | null = null
  let test: { t: PlanTest, line: number, body: string[] } | null = null

  const closeTest = () => {
    if (!test) return
    const { t, line, body } = test
    test = null
    if (t.retired) { t.steps = trimBlock(body); return }
    const first = body.findIndex(l => l.trim())
    if (first < 0 || !STEPS.test(body[first]!)) {
      errors.push(`${at(line)}: ${t.number} starts with "**Steps:**"`)
      return
    }
    const exp = body.findIndex((l, k) => k > first && EXPECTED.test(l))
    const stepLines = exp < 0 ? body.slice(first) : body.slice(first, exp)
    stepLines[0] = stepLines[0]!.replace(STEPS, '')
    t.steps = trimBlock(stepLines)
    if (exp >= 0) {
      const expLines = body.slice(exp)
      expLines[0] = expLines[0]!.replace(EXPECTED, '')
      t.expected = trimBlock(expLines)
    }
    if (!t.steps) errors.push(`${at(line)}: ${t.number} has no steps`)
    if (!t.expected && t.section !== '0') errors.push(`${at(line)}: ${t.number} needs "**Expected:**" with the exact result`)
  }
  const closeSection = () => {
    closeTest()
    if (section) { section.intro = trimBlock(intro); intro = [] }
  }

  for (; i < lines.length; i++) {
    const line = lines[i]!
    if (/^# /.test(line)) { errors.push(`${at(i)}: only one "# " heading, the plan's name`); continue }
    if (/^## /.test(line)) {
      const m = line.match(SECTION_HEADING)
      if (!m) { errors.push(`${at(i)}: a section heading reads "## A. Name" (0 for the test data)`); continue }
      if (!section) plan.intro = trimBlock(intro)
      closeSection()
      intro = []
      if (plan.sections.some(s => s.letter === m[1])) errors.push(`${at(i)}: section ${m[1]} appears twice`)
      const prev = plan.sections.at(-1)
      if (prev && sectionOrder(prev.letter, m[1]!) > 0) errors.push(`${at(i)}: section ${m[1]} comes after ${prev.letter}; keep sections in order`)
      section = { letter: m[1]!, name: m[2]!.trim(), intro: '', tests: [] }
      plan.sections.push(section)
      continue
    }
    if (/^### /.test(line)) {
      closeTest()
      const m = line.match(TEST_HEADING)
      if (!section) { errors.push(`${at(i)}: a test goes under a section heading`); continue }
      if (!m) { errors.push(`${at(i)}: a test heading reads "### A1. Title · 5 min · guest"`); continue }
      const number = m[1]!
      const parts = m[2]!.split(' · ').map(s => s.trim())
      const retired = parts.at(-1) === 'retired'
      const t: PlanTest = { section: section.letter, number, title: '', minutes: 0, access: 'guest', retired, steps: '', expected: '', sortOrder: plan.tests.length }
      if (!numberFits(section.letter, number)) errors.push(`${at(i)}: test number "${number}" should start with its section, like ${section.letter === '0' ? '0 or 01' : `${section.letter}1`}`)
      if (seen.has(number)) errors.push(`${at(i)}: ${number} is used twice (also line ${seen.get(number)! + 1})`)
      seen.set(number, i)
      if (retired) t.title = parts.slice(0, -1).join(' · ')
      else {
        const access = parts.at(-1) ?? ''
        const minutes = (parts.at(-2) ?? '').match(/^(\d+) min$/)
        t.title = parts.slice(0, -2).join(' · ')
        if (!ACCESS.has(access as TestAccess)) errors.push(`${at(i)}: ${number} ends with its access: guest, backoffice or sysadmin`)
        else t.access = access as TestAccess
        if (!minutes || Number(minutes[1]) < 1 || Number(minutes[1]) > MAX_MINUTES) errors.push(`${at(i)}: ${number} gives its minutes as "· 5 min ·", from 1 to ${MAX_MINUTES}`)
        else t.minutes = Number(minutes[1])
      }
      if (!t.title || t.title.length > 300) errors.push(`${at(i)}: ${number} needs a short title of up to 300 characters`)
      section.tests.push(t)
      plan.tests.push(t)
      test = { t, line: i, body: [] }
      continue
    }
    if (test) test.body.push(line)
    else intro.push(line)
  }
  if (!section) plan.intro = trimBlock(intro)
  closeSection()
  if (plan.name && !plan.sections.length) errors.push(`${file}: no sections; add "## 0. Test data" and "## A. …"`)
  if (plan.sections.length && !plan.tests.some(t => !t.retired)) errors.push(`${file}: no tests`)
  return { plan, errors }
}

/** The area's file name without .md: booking-payment */
export const areaOf = (file: string) => file.replace(/^.*[/:]/, '').replace(/\.md$/, '')

/**
 * Retest lines in docs/unreleased/ (D379) and docs/releases.md (D93) name a plan
 * and its sections: `- [Senchi test plan: guest booking](test-plans/guest-booking.md): new G; changed B`.
 * Returns the area (by its file or the plan's name) and each section named,
 * with whether it is new.
 */
export function parseRetestLine(line: string, plans: Array<{ area: string, name: string, sections: string[] }>) {
  const text = line.replace(/^\s*[-*]\s*/, '')
  const file = text.match(/test-plans\/([a-z0-9-]+)\.md/)?.[1]
  const label = (text.match(/^\[([^\]]+)\]/)?.[1] ?? text.split(':').slice(0, 2).join(':')).trim().toLowerCase()
  const plan = plans.find(p => p.area === file) ?? plans.find(p => label.startsWith(p.name.toLowerCase()))
  if (!plan) return null
  const rest = text.replace(/^\[[^\]]*\]\([^)]*\)/, '').replace(/^[^:]*test plan[^:]*:[^:]*/i, '')
  const sections: Array<{ letter: string, isNew: boolean }> = []
  for (const part of rest.split(/[,;]/)) {
    const isNew = /\bnew\b/i.test(part)
    for (const m of part.matchAll(/\b(0|[A-Z]{1,2})\b/g)) {
      if (plan.sections.includes(m[1]!) && !sections.some(s => s.letter === m[1])) sections.push({ letter: m[1]!, isNew })
    }
  }
  return { area: plan.area, sections }
}

/** The Retest lines of each release in a releases file (## Unreleased, ## 0.2.0 — 20 Dec 2026 — …) */
export function retestBlocks(md: string) {
  const out: Array<{ version: string, date: string | null, lines: string[] }> = []
  for (const part of md.replace(/\r\n?/g, '\n').split(/^## /m).slice(1)) {
    const [heading = '', ...rest] = part.split('\n')
    const [version = '', date] = heading.split(' — ').map(s => s.trim())
    const start = rest.findIndex(l => /^\*\*Retest\*\*/i.test(l.trim()))
    const lines: string[] = []
    if (start >= 0) {
      for (const l of rest.slice(start + 1)) {
        if (/^\*\*.+\*\*/.test(l.trim())) break
        if (/^\s*[-*]\s+/.test(l)) lines.push(l)
      }
    }
    out.push({ version, date: date ?? null, lines })
  }
  return out
}
