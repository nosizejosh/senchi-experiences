import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { awayWords, BASE_KINDS, baseKindsShown, readBasePlace, readBaseTown, samePlace, startersFor, type StarterPlace } from '../../../layers/field/shared/utils/basePlaces'
import { BASE_RULES } from '../../../layers/field/shared/utils/baseRules'
import { ATLAS_RULES } from '../../../layers/field/shared/utils/atlasRules'
import { startedHere, type Queued } from '../../../layers/field/shared/utils/phoneQueue'
import { PLACES_PAGE, TOWNS_PAGE } from './fixtures/placesgh'

const near = { nearMetres: ATLAS_RULES.defaults.nearMetres, alikePercent: BASE_RULES.defaults.alikePercent }
const senchi = { lat: 6.25, lng: 0.075, radiusMetres: 8000 }

describe('a row of PlacesGH\'s (#1306, D482)', () => {
  it('is kept as they have it, without the phone, the email, the photo or anything else we don\'t use', () => {
    expect(readBasePlace(PLACES_PAGE.data[0])).toEqual({
      id: 'gh_pl_5bn8bqg6was2', name: 'Cedi Beads', kind: 'tourism.attraction', lat: 6.1324877, lng: 0.0126618,
      town: 'Odumase Krobo', district: 'Lower Manya Krobo Municipal District', region: 'Eastern', confidence: 0.55, verification: 'unverified'
    })
    // The one with a phone, an email and a photo
    expect(JSON.stringify(readBasePlace(PLACES_PAGE.data[3]))).not.toMatch(/233|@|wikimedia|phone|image/)
  })
  it('a town, and the town a neighbourhood is in', () => {
    expect(TOWNS_PAGE.data.map(readBaseTown)).toEqual([
      { id: 'gh_lc_02bpnrabs2qs', name: 'Satawa', kind: 'hamlet', lat: 6.289529, lng: -0.2596647, town: null, district: 'Yilo-Krobo Municipal District', region: 'Eastern', population: null },
      { id: 'gh_lc_ckha142sg6zk', name: 'Korle Dudor', kind: 'neighbourhood', lat: 5.5461, lng: -0.2141, town: 'Accra', district: 'Accra Metropolitan District', region: 'Greater Accra', population: null }
    ])
  })
  it('is left out when it can\'t be read, or isn\'t in Ghana', () => {
    const good = PLACES_PAGE.data[0]!
    for (const bad of [null, 'x', [], {}, { ...good, id: '1; drop table' }, { ...good, name: '  ' }, { ...good, location: null }, { ...good, location: { lat: '6.1', lng: 0 } }, { ...good, location: { lat: 51.5, lng: -0.1 } }, { ...good, category: 'A thing' }]) expect(readBasePlace(bad), JSON.stringify(bad)).toBeNull()
    expect(readBaseTown({ ...TOWNS_PAGE.data[0], id: 'gh_pl_02bpnrabs2qs' })).toBeNull()
  })
})

describe('what a scout is shown', () => {
  it('every kind suggests one that a migration makes, or none', () => {
    const dir = join(__dirname, '../../../supabase/migrations')
    const sql = readdirSync(dir).filter(f => f.endsWith('.sql')).map(f => readFileSync(join(dir, f), 'utf8')).join('\n')
    for (const { category } of Object.values(BASE_KINDS)) if (category) expect(sql).toMatch(new RegExp(`\\('${category}', '[^']+', \\d+\\)`))
  })
  it('hospitals, police and fuel stations are never among them, whatever the setting', () => {
    const all = baseKindsShown({ sights: 'yes', stays: 'yes', markets: 'yes' })
    expect(all).toHaveLength(13)
    expect(all.filter(k => /^(health|emergency|transport|religion|education|finance)/.test(k))).toEqual([])
    expect(baseKindsShown({ sights: 'no', stays: 'yes', markets: 'no' })).toEqual(['tourism.hotel', 'tourism.guest_house', 'tourism.resort'])
    expect(baseKindsShown(BASE_RULES.defaults)).toEqual(all)
  })

  const at = (id: string, name: string, lat: number, lng: number): StarterPlace => ({ id, name, kind: 'tourism.attraction', town: null, lat, lng })
  // PlacesGH has the waterfall at Huhunya twice, 31 metres apart (31 December 2026)
  const falls = [at('b', 'Huhunya Waterfalls', 6.1613655, -0.1775628), at('a', 'Huhunya Waterfalls', 6.1612107, -0.1777981)]
  const wide = { ...senchi, radiusMetres: 40_000 }
  it('the same place twice is shown once', () => {
    expect(samePlace(falls[0]!, falls[1]!, near)).toBe(true)
    expect(startersFor(falls, [wide], [], near, 100).list).toHaveLength(1)
    // The same name in another town, and a neighbour with another name, are other places
    expect(startersFor([falls[0]!, at('c', 'Huhunya Waterfalls', 6.2, -0.1775628), at('d', 'Umbrella Rock', 6.1613655, -0.1775628)], [wide], [], near, 100).list).toHaveLength(3)
  })
  it('one a scout found already isn\'t offered', () => {
    expect(startersFor(falls, [wide], [{ name: 'huhunya waterfall', lat: 6.1613, lng: -0.1777 }], near, 100).list).toEqual([])
  })
  it('neighbours with much the same name are two places: nobody is asked, so a wrong guess would hide one for good', () => {
    for (const [a, b] of [['Grace Guest House', 'Peace Guest House'], ['Akosombo Hotel', 'Akosombo Hostel']] as const) expect(startersFor([at('a', a, 6.25, 0.075), at('b', b, 6.2503, 0.075)], [wide], [], near, 100).list, a).toHaveLength(2)
  })
  it('one started on this phone and not sent yet isn\'t offered either', () => {
    const e = (kind: string, body: object) => ({ kind, send: { body } }) as unknown as Queued
    expect([...startedHere([e('add', { basePlace: 'gh_pl_x' }), e('add', {}), e('visit', { basePlace: 'gh_pl_y' })])]).toEqual(['gh_pl_x'])
  })
  it('only those inside an area, nearest its middle first, and says when there are more', () => {
    const rows = [at('far', 'Far', 6.30, 0.075), at('out', 'Out', 6.33, 0.075), at('mid', 'Mid', 6.251, 0.075), at('close', 'Close', 6.26, 0.075)]
    expect(startersFor(rows, [senchi], [], near, 100)).toEqual({ list: [rows[2], rows[3], rows[0]], more: false })
    expect(startersFor(rows, [senchi], [], near, 2)).toEqual({ list: [rows[2], rows[3]], more: true })
    expect(startersFor(rows, [], [], near, 2)).toEqual({ list: [], more: false })
  })
  it('stays quick with every sight and stay in Ghana in one area', () => {
    const many = Array.from({ length: 2215 }, (_, i) => at(String(i), `Place ${i}`, 5 + (i % 50) / 10, -2 + Math.floor(i / 50) / 20))
    const began = performance.now()
    expect(startersFor(many, [{ lat: 7.5, lng: -1, radiusMetres: 1_000_000 }], [], near, 300).list).toHaveLength(300)
    expect(performance.now() - began).toBeLessThan(500)
  })
  it('says how far in a few words', () => {
    expect([awayWords(4), awayWords(346), awayWords(997), awayWords(1234), awayWords(9960), awayWords(23_600)]).toEqual(['0 m', '350 m', '1.0 km', '1.2 km', '10 km', '24 km'])
  })
})
