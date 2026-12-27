import { describe, expect, it } from 'vitest'
import { becomesCompany, cedisTyped, daysWithoutNext, hoursInWords, leadProblem, measuresOf, middleOf, nextState, quoteHours, tidyLead, type LeadInput } from '../../../layers/pipeline/shared/utils/pipeline'
import { csvDay, csvRows, leadKey, readLeadCsv } from '../../../layers/pipeline/shared/utils/pipelineCsv'
import { PIPELINE_RULES } from '../../../layers/pipeline/shared/utils/pipelineRules'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { activityFacts, activityChange, activityPlatformOnly, activitySubject } from '../../../layers/activity/shared/utils/activity'
import { activityWords } from '../../../layers/activity/shared/utils/activityWords'

const lead = (o: Partial<LeadInput> = {}): LeadInput => ({ kind: 'company', name: 'Acme Ghana', contactName: null, contactRole: null, stage: 'found', valuePesewas: null, source: null, nextStep: null, nextOn: null, notes: null, ...o })

describe('a lead (#1095, D439)', () => {
  it('is tidied, its notes keeping their lines', () => {
    expect(tidyLead(lead({ name: '  Acme   Ghana ', source: ' ', nextOn: '', notes: ' one\ntwo ' }))).toMatchObject({ name: 'Acme Ghana', source: null, nextOn: null, notes: 'one\ntwo' })
  })
  it('says what is wrong with it in words', () => {
    expect(leadProblem(lead())).toBeNull()
    expect(leadProblem(lead({ name: 'A' }))).toMatch(/name, 2 to 120/)
    expect(leadProblem(lead({ nextOn: '2027-01-05' }))).toMatch(/what happens on that day/)
    expect(leadProblem(lead({ nextStep: 'Ring', nextOn: '2027-02-30' }))).toMatch(/YYYY-MM-DD/)
    expect(leadProblem(lead({ valuePesewas: 1_000_000_001 }))).toMatch(/GH₵10,000,000/)
    expect(leadProblem(lead({ notes: 'x'.repeat(2001) }))).toMatch(/at most 2,000/)
  })
  it('only a company or an institution becomes a Company', () => {
    expect((['company', 'institution', 'organiser', 'sponsor'] as const).filter(becomesCompany)).toEqual(['company', 'institution'])
  })
  it.each([['GH₵1,250.50', 125050], ['1250.5', 125050], ['GHS 12,000', 1200000], ['1,250,000.5', 125000050], ['12 000', 1200000], ['0', 0], ['', null], ['  ', null]])('reads %s as %s pesewas', (t, n) => expect(cedisTyped(t)).toBe(n))
  it.each(['about 5000', '12.345', '-5', '1.2.3', '1250,50', '12,00', '1,2500'])('%s is no amount', t => expect(cedisTyped(t)).toBeNaN())
})

describe('the next step (R13)', () => {
  const today = '2027-03-10'
  const l = (o: object) => ({ stage: 'talking' as const, nextStep: 'Ring', nextOn: '2027-03-12', nextChangedAt: '2027-03-01T09:00:00.000Z', ...o })
  it('is late, soon, set, missing or over', () => {
    expect(nextState(l({ nextOn: '2027-03-09' }), today, 7)).toBe('late')
    expect(nextState(l({ nextOn: '2027-03-10' }), today, 7)).toBe('soon')
    expect(nextState(l({ nextOn: '2027-03-17' }), today, 7)).toBe('soon')
    expect(nextState(l({ nextOn: '2027-03-18' }), today, 7)).toBe('set')
    expect(nextState(l({ nextOn: null }), today, 7)).toBe('none')
    expect(nextState(l({ stage: 'won', nextOn: '2027-03-01' }), today, 7)).toBe('over')
  })
  it('counts the days without one: from the day that passed, or from when it was last changed', () => {
    expect(daysWithoutNext(l({}), today)).toBe(0)
    expect(daysWithoutNext(l({ nextOn: today }), today)).toBe(0)
    expect(daysWithoutNext(l({ nextOn: '2027-03-07' }), today)).toBe(3)
    expect(daysWithoutNext(l({ nextOn: null }), today)).toBe(9)
    expect(daysWithoutNext(l({ stage: 'lost', nextOn: null }), today)).toBeNull()
  })
})

describe('the measures (R13, R14, D440)', () => {
  const now = new Date('2027-03-10T12:00:00Z')
  it('a quote is timed from asking to the first quote, and to now while it waits', () => {
    expect(quoteHours('2027-03-09T10:00:00Z', '2027-03-09T15:30:00Z', now)).toBe(5.5)
    expect(quoteHours('2027-03-09T10:00:00Z', null, now)).toBe(26)
    expect([middleOf([]), middleOf([30, 1, 4]), middleOf([1, 4])]).toEqual([null, 4, 2.5])
    expect([hoursInWords(0.5), hoursInWords(1), hoursInWords(47), hoursInWords(72)]).toEqual(['30 minutes', '1 hour', '47 hours', '3 days'])
  })
  it('counts what is open, waiting and answered in the days asked for, never what ended unquoted', () => {
    const base = { nextStep: null, nextOn: null, nextChangedAt: '2027-03-01T09:00:00.000Z' }
    const m = measuresOf(
      [{ ...base, stage: 'found' }, { ...base, stage: 'lost' }, { ...base, stage: 'talking', nextStep: 'Ring', nextOn: '2027-03-08' }, { ...base, stage: 'quoted', nextStep: 'Ring', nextOn: '2027-03-20' }],
      [
        { askedAt: '2027-03-09T12:00:00Z', quotedAt: null, waiting: true },
        { askedAt: '2027-01-01T12:00:00Z', quotedAt: null, waiting: false },
        { askedAt: '2027-03-01T08:00:00Z', quotedAt: '2027-03-01T12:00:00Z', waiting: false },
        { askedAt: '2027-03-02T08:00:00Z', quotedAt: '2027-03-03T14:00:00Z', waiting: false },
        { askedAt: '2026-11-01T08:00:00Z', quotedAt: '2026-11-09T08:00:00Z', waiting: false }
      ], now, 90)
    expect(m).toEqual({ nextStep: { without: 2, oldestDays: 9 }, quotes: { waiting: 1, longestWaitHours: 24, answered: 2, middleHours: 17, slowestHours: 30, days: 90 } })
  })
  it('says nothing, not nought, when there is nothing to measure', () => {
    expect(measuresOf([], [], now, 90)).toEqual({ nextStep: { without: 0, oldestDays: 0 }, quotes: { waiting: 0, longestWaitHours: null, answered: 0, middleHours: null, slowestHours: null, days: 90 } })
  })
})

describe('leads from a CSV (#1095)', () => {
  const tracker = [
    'name,kind,contact,role,warmth,stage,value,margin,next,nextDate,source,notes',
    'Volta River Authority,institution,,,,Target,,,Find the admin or HR contact,2027-02-19,"Go-to-Market Strategy, 28 Nov 2026","Wave 3. Corporate rate, monthly invoice"',
    'Dodi World,partner,,,,Identified,,,Call,2026-12-04,,',
    'Acme Ghana,corporate,Ama Test,HR lead,warm,Quote sent,"12,000",2400,Ring,12/02/2027,,"She said ""yes""',
    'on the phone"',
    'Old Mutual,corporate,,,,Delivered,,,,,,'
  ].join('\r\n')

  it('reads quotes, commas and line breaks inside a cell, and the marks Excel adds', () => {
    expect(csvRows('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n')).toEqual([['a', 'b'], ['x, "y"\nz', '2']])
    expect(csvRows('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']])
  })
  it('takes the tracker as it is: its kinds, its stages, what has no box in the notes, partners left out by name', () => {
    const r = readLeadCsv(tracker, new Set(), 500)
    expect(r.error).toBeNull()
    expect(r.leads.map(l => [l.name, l.kind, l.stage, l.nextOn, l.valuePesewas])).toEqual([
      ['Volta River Authority', 'institution', 'found', '2027-02-19', null],
      ['Acme Ghana', 'company', 'quoted', '2027-02-12', 1200000],
      ['Old Mutual', 'company', 'won', null, null]
    ])
    expect(r.leads[1]!.notes).toBe('She said "yes"\non the phone\nHow well we know them: warm\nWe would keep: GH₵2400')
    expect(r.leads[2]!.notes).toBe('In the tracker: Delivered')
    expect(r.skipped).toEqual([{ row: 3, name: 'Dodi World', why: 'a partner to sign, not a lead' }])
  })
  it('skips what it can\'t read, saying why, and never adds a lead twice', () => {
    const r = readLeadCsv('Name,Kind,Stage,Value,Next step date,Next step\nAcme,company,,,,\nACME ,company,,,,\nHere,sponsor,,,,\nB1,charity,,,,\nB2,company,warm,,,\nB3,company,,lots,,\nB4,company,,,31/02/2027,Ring\nB5,company,,,2027-02-01,\n,company,,,,', new Set([leadKey('sponsor', 'here')]), 500)
    expect(r.leads.map(l => l.name)).toEqual(['Acme'])
    expect(r.skipped.map(s => [s.row, s.why])).toEqual([
      [3, 'twice in this file'], [4, 'already in the pipeline'], [5, 'its kind "charity" isn\'t one of company, institution, organiser, sponsor'],
      [6, 'its stage "warm" isn\'t one of found, approached, talking, quoted, won, lost'], [7, 'its value "lots" isn\'t an amount'],
      [8, 'its date "31/02/2027" isn\'t a day like 2027-02-12 or 12/02/2027'], [9, 'Say what happens on that day'], [10, 'Give its name, 2 to 120 characters']
    ])
  })
  it('numbers a skipped row as the spreadsheet does, empty rows between them or not', () => {
    const r = readLeadCsv('name;kind;value\nAcme;company;1250,50\n;;\n\nBeta;charity;\n;;\n', new Set(), 500)
    expect(r.skipped.map(s => [s.row, s.why.split(' isn')[0]])).toEqual([[2, 'its value "1250,50"'], [5, 'its kind "charity"']])
  })
  it('refuses a file with no names, no rows or too many', () => {
    expect(readLeadCsv('', new Set(), 10).error).toMatch(/empty/)
    expect(readLeadCsv('company\nAcme', new Set(), 10).error).toMatch(/name and kind/)
    expect(readLeadCsv('name,kind', new Set(), 10).error).toMatch(/no leads/)
    expect(readLeadCsv(`name,kind\n${'x,company\n'.repeat(11)}`, new Set(), 10).error).toMatch(/11 rows; one import takes 10/)
  })
  it('reads a day the way Ghana writes it', () => {
    expect([csvDay('2027-02-12'), csvDay('12/02/2027'), csvDay('1.3.2027'), csvDay(''), csvDay('Feb 12')]).toEqual(['2027-02-12', '2027-02-12', '2027-03-01', null, undefined])
  })
})

describe('its settings and its log', () => {
  it('the defaults are inside their own bounds', () => {
    expect(checkRules(PIPELINE_RULES, PIPELINE_RULES.defaults)).toEqual({ settings: PIPELINE_RULES.defaults })
    expect(checkRules(PIPELINE_RULES, { ...PIPELINE_RULES.defaults, importRows: 2001 })).toHaveProperty('error')
  })
  it('an event keeps the stage and the amount, and never a word of what a lead says', () => {
    expect(activitySubject('pipeline_lead', '01a22222-2222-7222-8222-222222222222').id).toBe('01a22222-2222-7222-8222-222222222222')
    expect(activityFacts({ kind: 'sponsor', to: 'talking', leads: 3, name: 'Ama Test' })).toEqual({ facts: { kind: 'sponsor', to: 'talking', leads: 3 }, left: ['name'] })
    expect(activityChange([{ field: 'askedAt', before: '2027-03-01T08:00:00.000Z', after: '2027-02-28T10:00:00.000Z' }])).toEqual([{ field: 'askedAt', before: '2027-03-01T08:00:00.000Z', after: '2027-02-28T10:00:00.000Z' }])
    expect(activityChange([{ field: 'stage', before: 'found', after: 'approached' }, { field: 'contactName', before: null, after: 'Ama Test' }, { field: 'nextStep', before: null, after: 'Ring Ama' }, { field: 'notes', before: 'a', after: 'b' }])).toEqual([
      { field: 'stage', before: 'found', after: 'approached' }, { field: 'contactName', kept: false }, { field: 'nextStep', kept: false }, { field: 'notes', kept: false }
    ])
  })
  it('stays 82Brands\' own, and has words', () => {
    for (const a of ['lead_added', 'lead_changed', 'stage_changed', 'lead_won', 'leads_imported', 'quote_linked', 'quote_changed', 'quote_unlinked']) {
      expect(activityPlatformOnly(`pipeline.${a}`), a).toBe(true)
      expect(activityWords(`pipeline.${a}`), a).toMatch(/lead/i)
    }
  })
})
