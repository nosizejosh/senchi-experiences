/**
 * A test plan's tests, pasted as CSV into System → Test Lab (#279, D64).
 * One line per test: section,number,title,minutes,access. A header line is
 * optional; titles with commas go in double quotes. Minutes default to 5 and
 * access to guest. Shared by the import route and the page's preview.
 */
export type TestAccess = 'guest' | 'backoffice' | 'sysadmin'
export interface PlanCase { section: string, number: string, title: string, minutes: number, access: TestAccess, sortOrder: number }
export interface PlanCsvResult { cases: PlanCase[], errors: string[] }

const ACCESS = new Set<TestAccess>(['guest', 'backoffice', 'sysadmin'])
const SECTION = /^(0|[A-Z]{1,3})$/
export const MAX_CASES = 1000

/** Split one CSV line, honouring double quotes ("" is a quote inside one) */
export function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (ch === '"') quoted = false
      else cur += ch
    }
    else if (ch === '"' && cur.trim() === '') { quoted = true; cur = '' }
    else if (ch === ',') { out.push(cur.trim()); cur = '' }
    else cur += ch
  }
  out.push(cur.trim())
  return out
}

export function parsePlanCsv(text: string): PlanCsvResult {
  const cases: PlanCase[] = []
  const errors: string[] = []
  const seen = new Set<string>()
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  lines.forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    const [sectionRaw = '', numberRaw = '', title = '', minutesRaw = '', accessRaw = ''] = splitCsvLine(line)
    if (i === 0 && sectionRaw.toLowerCase() === 'section') return
    const at = `Line ${i + 1}`
    const section = sectionRaw.toUpperCase()
    const number = numberRaw.toUpperCase().replace(/\s+/g, '')
    if (!SECTION.test(section)) return void errors.push(`${at}: section "${sectionRaw}" should be 0 or letters (A, B … AG)`)
    // Section 0's set-up test is numbered just 0, as in the plans' Claude Docs (#350)
    if (!(section === '0' && number === '0') && !new RegExp(`^${section}\\d{1,3}[A-Z]?$`).test(number)) return void errors.push(`${at}: test number "${numberRaw}" should start with its section, like ${section}1`)
    if (!title || title.length > 300) return void errors.push(`${at}: ${number} needs a title of up to 300 characters`)
    const minutes = minutesRaw === '' ? 5 : Number(minutesRaw)
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) return void errors.push(`${at}: ${number} minutes should be a whole number from 1 to 240`)
    const access = (accessRaw === '' ? 'guest' : accessRaw.toLowerCase().replace(/[\s-]/g, '')) as TestAccess
    if (!ACCESS.has(access)) return void errors.push(`${at}: ${number} access should be guest, backoffice or sysadmin`)
    if (seen.has(number)) return void errors.push(`${at}: ${number} appears twice`)
    seen.add(number)
    cases.push({ section, number, title, minutes, access, sortOrder: cases.length })
  })
  if (cases.length > MAX_CASES) errors.push(`A plan can hold up to ${MAX_CASES} tests; this has ${cases.length}`)
  if (!cases.length && !errors.length) errors.push('No tests found: one line per test, section,number,title,minutes,access')
  return { cases, errors }
}
