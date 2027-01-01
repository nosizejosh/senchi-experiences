import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FIELD_REPORT_RULES, fieldReportOwners, REPORT_DUTY } from '../../../layers/field/shared/utils/fieldReportRules'
import { answerMinutes, checkReport, reportClockWords, closeProblem, REPORT_KIND_LIST, reportIssue, reportStateWords, ROUTED_KINDS, URGENCY_LIST, weekWords, type FieldReportInput } from '../../../layers/field/shared/utils/fieldReports'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { activityFacts, activityKind } from '../../../layers/activity/shared/utils/activity'

/** A problem reported from the field (#1108, D495) */
const root = join(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const a: FieldReportInput = { id: 'r', kind: 'partner', urgency: 'today', note: ' The boat has no jackets ', photo: false, at: '2026-12-31T10:00:00Z', where: null }
const D = FIELD_REPORT_RULES.defaults

describe('what a scout sends', () => {
  it('is tidied; without a note it needs a photo', () => {
    expect(checkReport(a)).toEqual({ fields: { kind: 'partner', urgency: 'today', note: 'The boat has no jackets', where: null } })
    expect(checkReport({ ...a, note: '  ' })).toEqual({ problem: 'Write what happened, or take a photo.' })
    expect(checkReport({ ...a, note: null, photo: true })).toMatchObject({ fields: { note: null } })
    expect(checkReport({ ...a, note: 'x'.repeat(1001) })).toHaveProperty('problem')
    expect(checkReport({ ...a, where: { lat: 91, lng: 0 } })).toHaveProperty('problem')
  })
  it('for safety is always now, and goes with nothing else on it', () => {
    expect(checkReport({ ...a, kind: 'safety', urgency: 'later', note: null })).toEqual({ fields: { kind: 'safety', urgency: 'now', note: null, where: null } })
  })
  it('refuses a kind or an urgency there isn\'t', () => {
    expect(checkReport({ ...a, kind: 'constructor' as never })).toHaveProperty('problem')
    expect(checkReport({ ...a, urgency: 'toString' as never })).toHaveProperty('problem')
  })
})

describe('the clock', () => {
  it('by the settings: safety\'s own, else how urgent it is', () => {
    expect(URGENCY_LIST.map(u => answerMinutes('safety', u, D))).toEqual([15, 15, 15])
    expect(URGENCY_LIST.map(u => answerMinutes('guest', u, D))).toEqual([30, 240, 2880])
  })
  it('says what is left, how late it is, and how long the answer took', () => {
    const r = { arrivedAt: '2026-12-31T10:00:00Z', dueAt: '2026-12-31T10:30:00Z', answeredAt: null }
    expect(reportClockWords(r, new Date('2026-12-31T10:10:00Z'))).toEqual({ words: '20 minutes left to answer', late: false })
    expect(reportClockWords(r, new Date('2026-12-31T13:30:00Z'))).toEqual({ words: 'Late by 3 hours', late: true })
    expect(reportClockWords({ ...r, answeredAt: '2026-12-31T10:12:00Z' }, new Date('2027-01-31T00:00:00Z'))).toEqual({ words: 'Answered in 12 minutes', late: false })
    expect(reportClockWords({ ...r, answeredAt: '2026-12-31T10:31:00Z' }, new Date())).toMatchObject({ late: true })
  })
  it('the settings fit together', () => {
    expect(checkRules(FIELD_REPORT_RULES, D)).toEqual({ settings: D })
    expect(D.open).toBe('off')
    expect(checkRules(FIELD_REPORT_RULES, { ...D, nowMinutes: 240, todayMinutes: 60 })).toHaveProperty('error')
    expect(checkRules(FIELD_REPORT_RULES, { ...D, todayMinutes: 720, laterHours: 12 })).toHaveProperty('settings')
  })
})

describe('a safety report', () => {
  it('can\'t be closed without saying what was done; the others can', () => {
    for (const k of REPORT_KIND_LIST) expect(closeProblem(k, '') === null, k).toBe(k !== 'safety')
    expect(closeProblem('safety', 'ok')).not.toBeNull()
    expect(closeProblem('safety', 'She is home')).toBeNull()
  })
  it('the table refuses it too', () => {
    const sql = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'supabase/migrations/*_field_reports.sql'], { cwd: root, encoding: 'utf8' }).trim()
    expect(read(sql)).toMatch(/"field_report_safety_check" CHECK \("field_report"\."kind" <> 'safety' or "field_report"\."closed_at" is null or .*btrim\("field_report"\."close_note"\)\), 0\) >= 3\)/)
  })
  it('goes to nobody by choice: the settings have no owner for it', () => {
    const g = fieldReportOwners([{ id: 'u1', name: 'Esi' }], 'Josh')
    expect(g.fields.map(f => f.key)).toEqual(ROUTED_KINDS)
    expect(ROUTED_KINDS).not.toContain('safety')
    expect(g.defaults).toMatchObject({ guest: REPORT_DUTY })
    expect(read('layers/field/server/utils/fieldReportOwnersNow.ts')).toContain('kind === \'safety\' ? REPORT_DUTY :')
  })
  it('never says somebody was called while it is still on the phone', () => {
    expect(reportStateWords({ kind: 'safety', state: 'waiting' })).toBe('Not sent yet: nobody has been called')
    expect(reportStateWords({ kind: 'safety', state: 'sent' })).toBe('Sent: nobody has said they have it yet')
    expect(reportStateWords({ kind: 'site', state: 'sent' })).toBe('Sent to us')
  })
})

describe('an issue from one', () => {
  it('has what was read and a link, and says nothing of who, where or the photo itself', () => {
    const i = reportIssue({ title: 'The map is blank', words: 'On 3G it never draws.', reportUrl: 'https://x/admin/82brands/trip-days/field?report=1', photo: true })
    expect(i.title).toBe('[Field] The map is blank')
    expect(i.body).toContain('a photo, in the [field report](https://x/')
    expect(i.labels).toEqual(['bug', 'field-report'])
  })
  it('goes by the Test Lab\'s own function, for a problem with the site alone, contacts taken out', () => {
    const code = read('layers/field/server/utils/fieldReports.ts')
    expect(code).toContain('import { createIssue } from \'../../../testlab/server/utils/github\'')
    const fn = code.split('export async function openReportIssue')[1]!.split('\n}\n')[0]!
    expect(fn).toContain('if (r.kind !== \'site\') throw')
    expect(fn).toContain('[withoutContacts(input.title)')
    expect(fn).not.toMatch(/r\.note|scout|r\.lat/)
  })
})

describe('the event log and the messages', () => {
  it('have the kind and how urgent, and nothing typed', () => {
    for (const kind of REPORT_KIND_LIST) for (const urgency of URGENCY_LIST) expect(activityFacts({ kind, urgency })).toEqual({ facts: { kind, urgency }, left: [] })
    expect(activityKind('field_report.sent')).toBe('partner')
    const calls = read('layers/field/server/utils/fieldReportCalls.ts')
    expect(calls).not.toMatch(/\.note|\.going|\.lat|\.phone/)
    expect(read('layers/field/server/utils/fieldReports.ts').split('async function emailAbout')[1]!.split('\n}\n')[0]).not.toMatch(/\.note|scoutId|\.lat/)
  })
})

it('the week in words', () => {
  expect(weekWords({ partner: 3, site: 1 })).toBe('3 about a partner, 1 about our site or app')
  expect(weekWords({})).toBe('')
})

describe('who may do what', () => {
  const files = (dir: string) => execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', dir], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => f.endsWith('.ts'))
  const firstLine = (f: string) => read(f).split('defineEventHandler(async (event) => {\n')[1]?.split('\n')[0]
  it('the desk asks for duty first, an issue for a sys-admin, who has which for two-step sign-in', () => {
    const desk = files('layers/field/server/api/trip-days')
    expect(desk.length).toBe(7)
    for (const f of desk) expect(firstLine(f), f).toMatch(/\/(?:issue|sorting)\./.test(f) ? /await requireSysAdmin\(event\)/ : /await requireDuty\(event\)/)
    expect(firstLine('layers/field/server/api/admin/scouts/report-owners.put.ts')).toContain('requireMoneyAdmin(event)')
    expect(firstLine('layers/field/server/api/admin/scouts/report-owners.get.ts')).toContain('requireSysAdmin(event)')
  })
  it('a scout\'s ask for a scout, and only about their own', () => {
    const scouts = files('layers/field/server/api/scout').filter(f => /\/(?:reports|check-ins)\//.test(f))
    expect(scouts.length).toBe(4)
    for (const f of scouts) expect(firstLine(f), f).toMatch(/await requireScout\(event, '(create|update)'\)/)
  })
  it('the roster and the calls are used through trip days\' functions, never its tables', () => {
    for (const f of files('layers/field').filter(f => /fieldReport|checkIn/i.test(f))) expect(read(f), f).not.toMatch(/\b(dutyCall|dutyPerson|dutyDay)\b/)
  })
})
