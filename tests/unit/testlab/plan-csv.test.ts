// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { parsePlanCsv, splitCsvLine } from '../../../layers/testlab/shared/utils/testPlanCsv'

describe('test plan CSV (#279)', () => {
  it('reads tests with defaults, a header and quoted titles', () => {
    const { cases, errors } = parsePlanCsv('section,number,title,minutes,access\nA,A1,Open the planner\nA,a2,"Keep, then skip a stop",8,guest\nC,C1,Edit a product,10,back office\n0,01,Set up test data,15,sysadmin')
    expect(errors).toEqual([])
    expect(cases.map(c => [c.section, c.number, c.minutes, c.access])).toEqual([
      ['A', 'A1', 5, 'guest'], ['A', 'A2', 8, 'guest'], ['C', 'C1', 10, 'backoffice'], ['0', '01', 15, 'sysadmin']
    ])
    expect(cases[1]!.title).toBe('Keep, then skip a stop')
    expect(cases.map(c => c.sortOrder)).toEqual([0, 1, 2, 3])
  })

  it('names the line and the problem', () => {
    const { cases, errors } = parsePlanCsv('A,B1,Wrong section\nA,A1,\nA,A2,Too long,500\nA,A3,Who,9,partner\nA,A4,Fine\nA,A4,Twice')
    expect(cases.map(c => c.number)).toEqual(['A4'])
    expect(errors).toEqual([
      'Line 1: test number "B1" should start with its section, like A1',
      'Line 2: A1 needs a title of up to 300 characters',
      'Line 3: A2 minutes should be a whole number from 1 to 240',
      'Line 4: A3 access should be guest, backoffice or sysadmin',
      'Line 6: A4 appears twice'
    ])
  })

  it('says when nothing was pasted', () => {
    expect(parsePlanCsv('\n  \n').errors[0]).toMatch(/No tests found/)
  })

  it('splits quoted fields with doubled quotes', () => {
    expect(splitCsvLine('A,A1,"Say ""hi"", then go",5')).toEqual(['A', 'A1', 'Say "hi", then go', '5'])
  })
})
