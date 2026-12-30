import { describe, expect, it } from 'vitest'
import { atlasCoverage, atlasFacts, atlasNext, atlasOff, atlasStage, checkAtlas, coverageParts, groupAtlas, nameKey, namesAlike, sameExperience, seasonWords, type AtlasProspect, type AtlasRow, type CoverEntry } from '../../../layers/field/shared/utils/atlas'
import { ATLAS_RULES } from '../../../layers/field/shared/utils/atlasRules'
import { atlasBody, atlasDraft } from '../../../layers/field/app/utils/atlasDraft'
import { emptyPack } from '../../../layers/field/shared/utils/packs'
import type { ScoutArea } from '../../../layers/field/shared/utils/scouts'

/** The atlas (#1109, D453, D454): one experience out of its reports, how far it has come, the same thing twice, and the grid */
const SENCHI = { lat: 6.2036, lng: 0.0893 }
/** Metres north */
const north = (m: number) => ({ lat: SENCHI.lat + m / 111_195, lng: SENCHI.lng })
let made = 0
const row = (over: Partial<AtlasRow> = {}): AtlasRow => ({
  id: `e${++made}`, source: 'office', mergedInto: null, mergedHow: null, createdAt: `2027-01-01T00:00:${String(made % 60).padStart(2, '0')}.000Z`, prospect: null, product: null,
  name: 'Zongo Kente', category: 'craft', sourceNote: null, areaId: null, lat: null, lng: null, contactName: null, contactPhone: null, about: null, rates: [], rateInWriting: false, days: [], places: null, papers: [], meetingLat: null, meetingLng: null, meetingNote: null, months: [], seasonNote: null, accessNote: null,
  consentWho: null, consent: 'not_asked', consentOn: null, notForSale: false, notSold: null, notPhotographed: null, photoRights: 'not_asked', photoRightsNote: null, verifiedOn: null, triedOn: null, triedResult: null, triedNote: null, ...over
})
const prospect = (over: Partial<AtlasProspect> = {}): AtlasProspect => ({ id: 'p1', name: 'Zongo Kente', category: 'craft', areaId: 'senchi', ...SENCHI, contactName: 'Maame', contactPhone: '+233555010203', status: 'talking', checkedOn: null, tried: null, visitedOn: '2027-01-02', pack: null, photos: 0, licences: 0, insurances: 0, scout: 'Ama', ...over })
const scouted = (p: Partial<AtlasProspect> = {}, over: Partial<AtlasRow> = {}) => row({ source: 'scout', name: null, category: null, prospect: prospect(p), ...over })
const product = (over = {}) => ({ id: 'g1', slug: 'kente', name: 'Weave a strip', live: true, testedOn: '2027-01-04', lat: null, lng: null, ...over })
const area = (id: string, at: { lat: number, lng: number }, radiusMetres = 3000, open = true): ScoutArea => ({ id, name: id, ...at, radiusMetres, open })
const facts = (...rows: AtlasRow[]) => atlasFacts([rows[0]!, ...rows.slice(1)], [area('senchi', SENCHI)], 300)
const near = ATLAS_RULES.defaults

describe('one experience, out of what everybody said', () => {
  it('reads the scout\'s answers, and the office\'s over them', () => {
    expect(facts(scouted())).toMatchObject({ name: 'Zongo Kente', category: 'craft', pin: SENCHI, contactPhone: '+233555010203', areaId: 'senchi' })
    expect(facts(scouted({}, { name: 'Zongo Kente House', contactPhone: '+233200000001' }))).toMatchObject({ name: 'Zongo Kente House', category: 'craft', contactName: 'Maame', contactPhone: '+233200000001' })
  })
  it('reads the scout\'s pack, and the office\'s rate over it', () => {
    const pack = { ...emptyPack('craft'), rates: [{ label: 'Adult', pesewas: 15_000, basis: 'per_person' as const }], days: [1, 5], places: 8, meeting: north(20), meetingNote: 'The blue door' }
    expect(facts(scouted({ pack }))).toMatchObject({ rates: pack.rates, rateInWriting: false, days: [1, 5], places: 8, meeting: north(20), meetingNote: 'The blue door' })
    expect(facts(scouted({ pack }, { rateInWriting: true })).rateInWriting).toBe(true)
    expect(facts(scouted({ pack }, { rates: [{ label: 'Adult', pesewas: 12_000, basis: 'per_person' }] })).rates[0]!.pesewas).toBe(12_000)
  })
  it('a contact is one person: a name is never put beside somebody else\'s phone', () => {
    expect(facts(row({ contactName: 'Kofi' }), scouted())).toMatchObject({ contactName: 'Maame', contactPhone: '+233555010203' })
    expect(facts(row({ contactName: 'Kofi' }), row())).toMatchObject({ contactName: 'Kofi', contactPhone: null })
  })
  it('what may not be sold or photographed is kept from every report', () => {
    const f = facts(row({ notSold: 'The shrine', notPhotographed: 'The drums' }), row({ notSold: 'The shrine\nThe grove' }))
    expect([f.notSold, f.notPhotographed]).toEqual(['The shrine\nThe grove', 'The drums'])
    expect(facts(row(), row({ notForSale: true })).notForSale).toBe(true)
  })
  it('groups what was merged, at any depth, under the one it was merged into', () => {
    const [a, b, c, d] = [row(), row(), row(), row()]
    b.mergedInto = a.id
    c.mergedInto = b.id
    expect(groupAtlas([c, b, a, d]).map(g => g.map(r => r.id))).toEqual([[a.id, b.id, c.id], [d.id]])
    // Cleared with its business: what was merged into it stands by itself again
    expect(groupAtlas([b, c]).map(g => g[0].id)).toEqual([b.id])
  })
  it('its area is the scout\'s filing, else the one its pin is in, else where somebody said', () => {
    expect(facts(scouted({ areaId: 'filed' })).areaId).toBe('filed')
    expect(facts(scouted({ areaId: 'filed' }, north(100))).areaId).toBe('senchi')
    expect(facts(row({ ...north(20_000), areaId: 'senchi' })).areaId).toBeNull()
    expect(facts(row({ areaId: 'senchi' })).areaId).toBe('senchi')
    // Filed under an area that is closed now, inside one that is open; and outside any
    const shut = [area('filed', SENCHI, 3000, false), area('senchi', SENCHI)]
    expect([atlasFacts([scouted({ areaId: 'filed' })], shut, 300).areaId, atlasFacts([scouted({ areaId: 'filed' })], shut.slice(0, 1), 300).areaId]).toEqual(['senchi', 'filed'])
  })
})

describe('how far it has come', () => {
  const at = (...rows: AtlasRow[]) => atlasStage(facts(...rows))
  const sent = { ...emptyPack('craft'), status: 'submitted' as const, submittedAt: '2027-01-02T00:00:00.000Z' }
  it('heard of until it has a pin and somebody to ask, whatever else is written', () => {
    expect(at(row())).toBe('heard')
    expect(at(row(SENCHI))).toBe('heard')
    expect(at(row({ contactPhone: '+233555010203', triedOn: '2027-01-02', triedResult: 'good', verifiedOn: '2027-01-01' }))).toBe('heard')
    expect(at(row({ ...SENCHI, contactName: 'Kofi' }))).toBe('located')
  })
  it('verified by our call about its pack, or by the office; a pack that only came in isn\'t (#1106)', () => {
    expect(at(scouted())).toBe('located')
    expect(at(scouted({ pack: sent }))).toBe('located')
    expect(at(scouted({ pack: sent, checkedOn: '2027-01-03' }))).toBe('verified')
    expect(at(scouted({ pack: sent, checkedOn: '2027-01-03', status: 'declined' }))).toBe('located')
    expect(at(scouted({}, { verifiedOn: '2027-01-02' }))).toBe('verified')
  })
  it('tried only when the last verdict was good', () => {
    expect(at(scouted({}, { triedOn: '2027-01-03', triedResult: 'good' }))).toBe('tried')
    expect(at(scouted({}, { triedOn: '2027-01-03', triedResult: 'again' }))).toBe('located')
    expect(at(scouted({}, { triedOn: '2027-01-03', triedResult: 'good' }), row({ triedOn: '2027-02-01', triedResult: 'no' }))).toBe('located')
  })
  it('tried by the test of a scout\'s pack; of that and what the office typed, the newest', () => {
    const tested = (on: string, result: 'good' | 'again') => scouted({ tried: { on, result, note: 'Ours' } })
    expect(at(tested('2027-01-03', 'good'))).toBe('tried')
    expect(at(tested('2027-01-03', 'again'))).toBe('located')
    expect(facts(tested('2027-01-03', 'again')).triedNote).toBe('Ours')
    expect(facts(tested('2027-01-03', 'good'), row({ triedOn: '2027-02-01', triedResult: 'no' })).triedResult).toBe('no')
    expect(facts(scouted({ tried: { on: '2027-01-03', result: 'again', note: null } }, { triedOn: '2027-01-03', triedResult: 'good' })).triedResult).toBe('good')
  })
  it('bookable only while guests can book it; a product tried before it was published counts as tried', () => {
    expect(at(row({ product: product() }))).toBe('bookable')
    expect(at(scouted({}, { product: product({ live: false }) }))).toBe('tried')
    expect(at(scouted({}, { product: product({ live: false, testedOn: null }) }))).toBe('located')
  })
  it('one nobody may sell, or that said no, is no help to its area', () => {
    const off = (...rows: AtlasRow[]) => atlasOff(facts(...rows))
    expect([off(row({ notForSale: true })), off(row({ consent: 'no' })), off(scouted({ status: 'declined' }))]).toEqual([true, true, true])
    // Another scout got a yes, or the office did
    expect([off(scouted({ status: 'declined' }), scouted({ id: 'p2', status: 'agreed' })), off(scouted({ status: 'declined' }, { consent: 'yes', consentOn: '2027-01-03' })), off(row())]).toEqual([false, false, false])
  })
  it('a no is never hidden by a merge: the newest answer stands, and a no to photos always', () => {
    const consent = (...rows: Partial<AtlasRow>[]) => facts(...rows.map(row) as [AtlasRow]).consent
    expect(consent({ consent: 'yes', consentOn: '2027-01-01' }, { consent: 'no', consentOn: '2027-02-01' })).toBe('no')
    expect(consent({ consent: 'yes', consentOn: '2027-03-01' }, { consent: 'no', consentOn: '2027-02-01' })).toBe('yes')
    expect(consent({ consent: 'yes', consentOn: '2027-02-01' }, { consent: 'no', consentOn: '2027-02-01' })).toBe('no')
    expect(facts(row({ photoRights: 'allowed' }), row({ photoRights: 'refused' })).photoRights).toBe('refused')
    // The scout heard no after the office's yes
    expect(atlasOff(facts(scouted({ status: 'declined', visitedOn: '2027-01-05' }, { consent: 'yes', consentOn: '2027-01-03' })))).toBe(true)
  })
  it('says what the next stage waits for', () => {
    expect(atlasNext(facts(row()))).toBe('Needs a pin and a contact.')
    expect(atlasNext(facts(row(SENCHI)))).toBe('Needs a contact.')
    expect(atlasNext(facts(scouted({}, { product: product({ live: false }) })))).toBe('Needs publishing.')
  })
})

describe('the same thing twice', () => {
  const phone = '+233555010203'
  const known = (over = {}) => ({ name: 'Zongo Kente', category: 'craft', pin: SENCHI, contactPhone: phone, product: null, ...over })
  const same = (a = {}, b = {}) => sameExperience(known(a), known(b), near)
  it('names are compared without capitals, accents, marks or a leading The', () => {
    expect(nameKey(' The Zongo-Kenté! ')).toBe('zongokente')
    expect(nameKey('Theo')).toBe('theo')
    expect(namesAlike('Akosombo Kente', 'Akosombo Kente Weavers')).toBe(77)
    expect(namesAlike('Senchi Kente', 'Senchi Beads')).toBe(50)
    expect(namesAlike('!!', '!!')).toBe(0)
  })
  it('sure with the same name and kind, and the place and phone agreeing or not known', () => {
    expect(same({}, { name: 'zongo kente', pin: north(99) })).toEqual({ sure: true, by: 'phone' })
    expect(same({}, { pin: null })).toEqual({ sure: true, by: 'phone' })
    expect(same({}, { contactPhone: null })).toEqual({ sure: true, by: 'name' })
  })
  it('asked when anything speaks against it', () => {
    const asked = { sure: false }
    expect(same({}, { contactPhone: '+233200000001' })).toMatchObject(asked)
    expect(same({}, { category: 'food' })).toMatchObject(asked)
    expect(same({}, { name: 'Zongo Kente Weavers' })).toMatchObject(asked)
    expect(same({}, { name: 'Grilled tilapia' })).toMatchObject(asked)
    expect(same({}, { pin: north(5000) })).toMatchObject(asked)
    expect(same({ pin: null, contactPhone: null }, {})).toMatchObject(asked)
  })
  it('two things when they are far apart, unlike, or both on sale', () => {
    expect(same({}, { pin: north(101), contactPhone: null })).toBeNull()
    expect(same({}, { name: 'Grilled tilapia', contactPhone: null })).toBeNull()
    expect(same({}, { name: 'Grilled tilapia', pin: north(5000) })).toBeNull()
    expect(same({ product: product() }, { product: product({ id: 'g2' }) })).toBeNull()
  })
})

describe('the grid', () => {
  const kinds = [{ key: 'water', name: 'On the water', retired: false }, { key: 'craft', name: 'Craft', retired: false }, { key: 'old', name: 'Old', retired: true }]
  const e = (stage: CoverEntry['stage'], category = 'water', areaId: string | null = 'a', off = false): CoverEntry => ({ stage, category, areaId, off })
  const areas = [{ id: 'a', name: 'A', open: true }, { id: 'shut', name: 'Shut', open: false }]
  const limits = { located: 3, bookable: 1 }
  it('counts everything from located on, and says what is short against R23', () => {
    const c = atlasCoverage([e('located'), e('tried'), e('heard'), e('bookable', 'craft'), e('located', 'craft'), e('verified', 'craft')], areas, kinds, limits)
    expect(c.rows).toEqual([{ areaId: 'a', area: 'A', cells: [{ category: 'water', heard: 1, located: 2, bookable: 0, gap: 'located' }, { category: 'craft', heard: 0, located: 3, bookable: 1, gap: null }, { category: 'old', heard: 0, located: 0, bookable: 0, gap: null }] }])
    expect([c.covered, c.cells]).toEqual([1, 2])
    expect(atlasCoverage([e('located'), e('tried'), e('located')], areas, kinds, limits).rows[0]!.cells[0]!.gap).toBe('bookable')
  })
  it('leaves out what can\'t be sold, and keeps closed areas and places in none apart', () => {
    const c = atlasCoverage([e('located', 'water', 'a', true), e('located', 'water', 'shut'), e('bookable', 'water', null)], areas, kinds, limits)
    expect(c.rows[0]!.cells[0]).toMatchObject({ located: 0, gap: 'located' })
    expect(c.elsewhere).toEqual({ heard: 0, located: 2, bookable: 1 })
  })
  it('a limit nobody has set is no gap', () => {
    expect(atlasCoverage([], areas, kinds, { located: null, bookable: null }).covered).toBe(2)
  })
  it('is a measure: the share covered, then each cell\'s two counts', () => {
    const parts = coverageParts(atlasCoverage([e('bookable', 'craft'), e('located', 'craft'), e('located', 'craft')], areas, kinds.slice(0, 2), limits))
    expect(parts).toEqual([{ part: '', unit: 'bp', value: 5000, top: 1, bottom: 2 }, { part: 'located:a:water', unit: 'count', value: 0 }, { part: 'bookable:a:water', unit: 'count', value: 0 }, { part: 'located:a:craft', unit: 'count', value: 3 }, { part: 'bookable:a:craft', unit: 'count', value: 1 }])
    expect(coverageParts(atlasCoverage([], [], kinds, limits))).toEqual([{ part: '', unit: 'bp', value: null, why: 'no_areas' }])
  })
})

describe('what is typed', () => {
  const check = (given: Parameters<typeof checkAtlas>[0]) => checkAtlas(given, '2027-01-10')
  it('is tidied, and only what was sent is kept', () => {
    expect(check({ name: '  Zongo   Kente ', contactPhone: '024 123 4567', months: [8, 3, 8] })).toEqual({ fields: { name: 'Zongo Kente', contactPhone: '+233241234567', months: [3, 8] } })
    expect(check({ contactPhone: ' ', lat: null, lng: null })).toEqual({ fields: { contactPhone: null, lat: null, lng: null } })
    expect(check({ consent: 'not_asked' })).toEqual({ fields: { consent: 'not_asked', consentOn: null } })
    expect(check({ consent: 'no' })).toEqual({ fields: { consent: 'no', consentOn: '2027-01-10' } })
  })
  it('says what to put right', () => {
    const wrong = [{ name: 'a' }, { contactPhone: '0241' }, { lat: 91, lng: 0 }, { lat: 6 }, { months: [13] }, { triedOn: '2027-01-11', triedResult: 'good' as const }, { triedOn: '2027-01-09', triedResult: null }, { verifiedOn: '2027-02-30' }, { rates: [{ label: '', pesewas: 100, basis: 'group' as const }] }, { papers: [{ kind: 'licence' as const, until: 'soon' }] }, { about: 'x'.repeat(2001) }]
    for (const w of wrong) expect(check(w), JSON.stringify(w).slice(0, 80)).toHaveProperty('problem')
  })
  it('a season is said as people say it, over the new year too', () => {
    expect([[], [3, 4, 5], [1, 2, 11, 12], [1, 6], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2]].map(seasonWords)).toEqual(['Not said', 'Mar to May', 'Nov to Feb', 'Jan, Jun', 'All year', 'Feb'])
  })
  it('the page sends only the boxes that changed', () => {
    const was = atlasDraft(facts(scouted({}, { triedOn: '2027-01-02', triedResult: 'again' })))
    expect(atlasBody(was, was)).toEqual({ body: {} })
    expect(atlasBody({ ...was, name: 'New', pin: '6.3, 0.05', triedResult: 'good', rates: [{ label: 'Adult', cedis: '1,250.50', basis: 'per_person' }, { label: '', cedis: '', basis: 'group' }] }, was))
      .toEqual({ body: { name: 'New', lat: 6.3, lng: 0.05, triedOn: '2027-01-02', triedResult: 'good', rates: [{ label: 'Adult', pesewas: 125_050, basis: 'per_person' }] } })
    expect(atlasBody({ ...was, pin: 'Senchi' }, was)).toHaveProperty('problem')
    expect(atlasBody({ ...was, pin: '' }, was)).toEqual({ body: { lat: null, lng: null, areaId: 'senchi' } })
  })
})
