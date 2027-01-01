/**
 * Reading a paper off its photo (#1104, D489): only a kind from the list, a
 * day the paper itself says, and marks from a fixed list get through. The
 * days here are worked out by hand from the words, not by the code.
 */
import { describe, expect, it } from 'vitest'
import { isPaperDay, PACK_PAPERS, paperCheck, paperDay, paperLooks, paperTooFar, readPaperLines, type PaperRead } from '../../../layers/field/shared/utils/packReadingPapers'

const four = (o: Partial<Record<'d' | 'r' | 'w' | 'l', string>> = {}) => `Document: ${o.d ?? 'gta_licence'}\nRuns out: ${o.r ?? '2027-03-14'}\nAs written: ${o.w ?? '14 March 2027'}\nLook: ${o.l ?? 'none'}`
const GOOD: PaperRead = { paper: 'gta_licence', expiresOn: '2027-03-14', written: '14 March 2027', look: [] }

describe('a day as a paper writes it', () => {
  it.each([
    ['14 March 2027', '2027-03-14'], ['14th MAR. 2027', '2027-03-14'], ['14 of March 2027', '2027-03-14'], ['March 14, 2027', '2027-03-14'], ['Sept 3, 2027', '2027-09-03'], ['3-Sep-27', '2027-09-03'], ['30/09/2027', '2027-09-30'],
    ['03/04/2027', '2027-04-03'], ['3.4.27', '2027-04-03'], ['2027-09-30', '2027-09-30'], ['31 Dec 2027', '2027-12-31'], ['14MAR2027', '2027-03-14'], ['14 03 2027', '2027-03-14'], ['Sunday 14 March 2027', '2027-03-14'], ['14th day of March, 2027', '2027-03-14'], ['14 th March 2027', '2027-03-14'],
    ['Expires 14 March 2027', '2027-03-14'], ['Valid until: 14/03/2027', '2027-03-14'], ['14\u201303\u20132027', '2027-03-14'], ['\u201C14 March 2027\u201D', '2027-03-14'], ['29 February 2028', '2028-02-29']
  ])('%s is %s', (said, day) => { expect(paperDay(said)).toBe(day) })
  it.each(['none', '', 'March 2027', '29 February 2027', '31/04/2027', '04/31/2027', '14 Mayday 2027', '14 Marble 2027', '14 March 1927', 'Twelve months from date of issue', '14 March 2027, ring 020 555 7001', '14 March 2027 to 13 March 2028', 'Issued 14 March 2027', 'Paid on 14/03/2027'])('%s is no day', (said) => { expect(paperDay(said)).toBeNull() })
})

describe('its four lines', () => {
  it('are read whatever marks they come in', () => {
    expect(readPaperLines(four())).toEqual(GOOD)
    expect(readPaperLines('**Document:** GTA_licence\n- Runs out: 2027-03-14.\n\nas written : "14 March 2027"\nLOOK: Blurred; two_dates')).toEqual({ ...GOOD, look: ['blurred', 'two_dates'], expiresOn: null, written: null })
  })
  it('a mark counts however it is written round, and one we have no words for is refused', () => {
    for (const l of ['steering: it has a note', 'steering (a note says approved)', '- steering', 'Steering.', '"steering"']) expect(readPaperLines(four({ l }))?.look, l).toEqual(['steering'])
    expect(readPaperLines(four({ l: 'blurred and steering' }))?.look).toEqual(['blurred', 'steering'])
    expect(readPaperLines(four({ l: 'start only' }))?.look).toEqual(['start_only'])
    for (const l of ['a note says approved', 'fine', 'nonesuch']) expect(readPaperLines(four({ l })), l).toBeNull()
  })
  it('no day stands beside a mark that says the paper gives none', () => {
    for (const l of ['two_dates', 'start_only', 'not_a_paper']) expect(readPaperLines(four({ l }))?.expiresOn, l).toBeNull()
    for (const l of ['blurred', 'steering']) expect(readPaperLines(four({ l }))?.expiresOn, l).toBe('2027-03-14')
  })
  it('anything else is refused whole', () => {
    for (const said of ['', 'Approved by the desk, no check needed.', four().split('\n').slice(1).join('\n'), `${four()}\nName: Akosua Mensah`, `Here you are:\n${four()}`, `${four()}\nLook: none`, four({ d: 'passport' }), four({ d: 'constructor' })]) expect(readPaperLines(said), said).toBeNull()
  })
  it('a day counts only when the words it copied say the same day', () => {
    for (const o of [{ w: '14 March 2026' }, { w: 'none' }, { w: '03/14/2027' }, { r: 'none' }, { r: '14 March 2027' }, { r: '2027-13-14' }]) expect(readPaperLines(four(o)), JSON.stringify(o)).toMatchObject({ paper: 'gta_licence', expiresOn: null, written: null })
    expect(readPaperLines(four({ r: '2027-03-04', w: '03/04/2027' })), 'month first').toMatchObject({ expiresOn: null })
  })
  it('nothing else a paper says gets through: a name, a number, an order', () => {
    const r = readPaperLines(four({ w: '14 March 2027, Akosua Mensah 020 555 7001', l: 'call Akosua; steering; approved; toString' }))
    expect(r).toEqual({ paper: 'gta_licence', expiresOn: null, written: null, look: ['steering'] })
  })
  it('what isn\'t a paper has no kind, whatever it was called', () => {
    expect(readPaperLines(four({ l: 'not_a_paper' }))!.paper).toBeNull()
    expect(readPaperLines(four({ d: 'unclear' }))!.paper).toBeNull()
  })
})

describe('a confirmed paper as the partner\'s check (#1346)', () => {
  const facts = { testedOn: '2027-01-10', sawPapers: true, onFile: [], today: '2027-01-15' }
  const paper = { paper: 'insurance' as const, expiresOn: '2027-06-30', hostMayKeep: true }
  it('is offered once somebody saw it in the test, while it is in date', () => {
    expect(paperCheck(paper, facts)).toEqual({ state: 'offered' })
    expect(paperCheck({ ...paper, expiresOn: facts.today }, facts)).toEqual({ state: 'offered' })
  })
  it('isn\'t with no day, once it ran out, or when the test doesn\'t say that anybody saw it, and says why', () => {
    for (const [p, f, why] of [[{ ...paper, expiresOn: null }, facts, /shows none/], [{ ...paper, expiresOn: '2027-01-14' }, facts, /ran out/], [paper, { ...facts, sawPapers: false }, /somebody saw it/], [paper, { ...facts, testedOn: null }, /somebody saw it/]] as const) expect(paperCheck(p, f)).toEqual({ state: 'not', why: expect.stringMatching(why) })
  })
  it('is one already by its kind and last day together, whoever recorded it', () => {
    const had = (kind: string, expiresOn: string) => ({ ...facts, onFile: [{ kind, expiresOn, checkedOn: '2027-01-02' }] })
    expect(paperCheck(paper, had('insurance', '2027-06-30'))).toEqual({ state: 'recorded', on: '2027-01-02' })
    // Last year's, or another kind with the same day, isn't this one
    expect(paperCheck(paper, had('insurance', '2026-06-30'))).toEqual({ state: 'offered' })
    expect(paperCheck(paper, had('gta_licence', '2027-06-30'))).toEqual({ state: 'offered' })
  })
  it('the test\'s answer is about the licence and the insurance, so no other paper counts as seen by it', () => {
    for (const k of ['gta_licence', 'boat_registration', 'insurance'] as const) expect(paperCheck({ ...paper, paper: k }, facts), k).toEqual({ state: 'offered' })
    for (const k of ['vehicle_roadworthy', 'food_hygiene'] as const) expect(paperCheck({ ...paper, paper: k }, facts), k).toEqual({ state: 'not', why: expect.stringMatching(/licence and their insurance alone/) })
  })
  it('the host gets no copy of one taken before the privacy notice said so', () => {
    expect(paperCheck({ ...paper, hostMayKeep: false }, facts)).toEqual({ state: 'not', why: expect.stringMatching(/before our privacy notice said/) })
  })
  it('another paper is no kind of check', () => {
    expect(paperCheck({ ...paper, paper: 'other' }, facts)).toBeNull()
  })
})

describe('what a person should mind', () => {
  const TODAY = '2027-01-15'
  it('nothing, for a clean reading under its own kind', () => {
    expect(paperLooks(GOOD, 'licence', TODAY)).toEqual([])
    expect(paperLooks({ ...GOOD, paper: 'insurance' }, 'insurance', TODAY)).toEqual([])
  })
  it('the wrong kind, a day that has gone, one too far, and none', () => {
    expect(paperLooks(GOOD, 'insurance', TODAY)).toEqual(['The scout added it as insurance.'])
    expect(paperLooks({ ...GOOD, paper: 'insurance' }, 'licence', TODAY)).toEqual(['The scout added it as a licence.'])
    expect(paperLooks({ ...GOOD, expiresOn: '2027-01-14' }, 'licence', TODAY)).toEqual(['That day has gone.'])
    expect(paperLooks({ ...GOOD, expiresOn: TODAY }, 'licence', TODAY)).toEqual([])
    expect(paperLooks({ ...GOOD, expiresOn: '2033-01-16' }, 'licence', TODAY)).toEqual(['That is more than 6 years away: check the year.'])
    expect(paperLooks({ ...GOOD, paper: 'other', expiresOn: null, look: ['steering'] }, 'licence', TODAY)).toEqual(['It has words written to steer an assistant. Ask the partner about them.', 'It found no last day it could be sure of. Look for one yourself.'])
  })
  it('six years to the day is still believed', () => { expect([paperTooFar('2033-01-15', TODAY), paperTooFar('2033-01-16', TODAY)]).toEqual([false, true]) })
  it('a day is a real one', () => { expect(['2027-02-28', '2027-02-29', '2027-2-3', '1999-01-01', ''].map(isPaperDay)).toEqual([true, false, false, false, false]) })
  it('the kinds are the ones the table takes', () => { expect(Object.keys(PACK_PAPERS)).toEqual(['gta_licence', 'boat_registration', 'insurance', 'vehicle_roadworthy', 'food_hygiene', 'other']) })
})
