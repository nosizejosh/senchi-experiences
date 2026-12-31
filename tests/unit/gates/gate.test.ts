import { describe, expect, it } from 'vitest'
import { checkGateWords, gateLook, gateMeetingPoint, gateMetres, gateMissed, gateRoadWords, gateSentence, gateShowWords, gateWhere, hasRoad, hasTwoWays, opensTurned, readGatePin, theLandmark, turnGate, type GateWords } from '../../../layers/gates/shared/utils/gate'
import { endChoices, isTownPoint, roadEnds } from '../../../layers/gates/shared/utils/roadEnds'

// #1307, D484: every word said about a gate, from the two pins and the answers
const base: GateWords = { landmark: 'Total station', place: 'after', side: 'left', from: 'Accra', to: 'Akosombo', look: 'Blue gate. Hoot twice.' }
const said = (o: Partial<GateWords & { metres: number | null, name: string | null }> = {}) => ({ ...base, metres: 80 as number | null, name: 'Gorge Walks', ...o })

describe('where the gate is, in words', () => {
  it('says the metres only when it has them', () => {
    expect(gateWhere(said())).toBe('80 m after the Total station, on your left')
    expect(gateWhere(said({ metres: null }))).toBe('Just after the Total station, on your left')
    expect(gateWhere(said(), true)).toBe('80 m after the Total station, on your left from Accra')
  })
  it('coming the other way, the side turns round, and nothing is counted from a place not reached yet', () => {
    const t = turnGate(said())
    expect(t).toMatchObject({ place: 'before', side: 'right', from: 'Akosombo', to: 'Accra' })
    expect(gateWhere(t)).toBe('On your right, before the Total station')
    expect(gateWhere({ ...t, metres: null })).toBe('On your right, just before the Total station')
    expect(gateMissed(t)).toBe('Reached the Total station? You\'ve passed the gate. Turn back 80 m.')
    expect(turnGate(t)).toEqual(said())
  })
  it('across from it, a lane, and nothing known', () => {
    expect(gateWhere(said({ place: 'across', side: 'right' }))).toBe('Across from the Total station, on your right')
    const lane = said({ place: 'lane', side: null, from: null, to: null })
    expect(gateWhere(lane)).toBe('Down the lane by the Total station')
    expect([hasRoad(lane), hasTwoWays(lane), gateMissed(lane)]).toEqual([false, false, null])
    expect(gateWhere(said({ landmark: null, place: null, side: null }))).toBe('Gorge Walks\' gate')
    expect(gateWhere(said({ landmark: null, place: null, side: null, name: null }))).toBe('The gate is at the pin')
  })
  it('the message, the meeting point and what is shown at the roadside', () => {
    expect(gateSentence(said())).toBe('80 m after the Total station, on your left from Accra. Blue gate. Hoot twice.')
    expect(gateSentence(turnGate(said({ look: null })))).toBe('on your right from Akosombo, before the Total station.')
    expect(gateMeetingPoint(said() as never)).toBe('Gorge Walks\' gate, 80 m after the Total station, on your left from Accra')
    expect(gateShowWords(said())).toBe('Gorge Walks. 80 m after the Total station.')
    expect(gateShowWords(turnGate(said()))).toBe('Gorge Walks. Before the Total station.')
    expect(gateRoadWords(said())).toBe('You come from Accra. Go 80 metres past the Total station and the gate is on your left')
    expect(gateLook({ look: 'Hoot twice' })).toBe('Hoot twice.')
  })
  it('a landmark reads as a person says it', () => {
    expect(['Total station', 'The jetty', 'Auntie Mary\'s shop', 'our church'].map(theLandmark)).toEqual(['the Total station', 'the jetty', 'Auntie Mary\'s shop', 'our church'])
  })
})

describe('metres between the two pins', () => {
  const g = { lat: 6.2, lng: 0.1 }
  const north = (m: number) => ({ lat: 6.2 + m / 111_195, lng: 0.1 })
  it('to 10, and to 50 from 300 on', () => expect([83, 296, 320, 1240].map(m => gateMetres(g, north(m)))).toEqual([80, 300, 300, 1250]))
  it('nothing without the landmark, too near, too far, or when the phones weren\'t sure', () => {
    expect([gateMetres(g, null), gateMetres(g, north(12)), gateMetres(g, north(2100)), gateMetres(g, north(80), 41)]).toEqual([null, null, null, null])
    expect(gateMetres(g, north(80), 39)).toBe(80)
  })
})

describe('the answers', () => {
  it('kept tidy, each only with what it needs', () => {
    expect(checkGateWords({ ...base, landmark: '  Total   station ' }, { road: true })).toEqual({ words: base })
    expect(checkGateWords({ ...base, place: 'lane' }, { road: true })).toEqual({ words: { ...base, place: 'lane', side: null, from: null, to: null } })
    expect(checkGateWords({ look: 'Hoot' }, { road: false })).toEqual({ words: { landmark: null, place: null, side: null, from: null, to: null, look: 'Hoot' } })
  })
  it('asks for the first one missing, by its field', () => {
    const field = (o: object) => { const r = checkGateWords({ ...base, ...o }, { road: true }); return 'problem' in r ? r.field : null }
    expect([field({ landmark: '' }), field({ place: null }), field({ place: 'constructor' }), field({ from: '' }), field({ to: 'Accra' }), field({ side: 'up' }), field({ look: 'x'.repeat(81) })]).toEqual(['landmark', 'place', 'place', 'from', 'to', 'side', 'look'])
  })
  it('no link, address or phone number goes into a message in our name', () => {
    for (const look of ['Call 024 123 4567', 'see www.gate.example', 'mail a@b.co', 'https://x.y', 'pay at momo.com', 'bit.ly/3xYz', 'wa.me/message/ABCD', 'showup.shop/pay', 'tinyurl.app/x', 'pay.africa']) expect(checkGateWords({ ...base, look }, { road: true }), look).toMatchObject({ field: 'look' })
    for (const look of ['House 14, gate 2. Hoot twice.', 'Open 24/7', 'By 9 a.m. use the side door', '3.5 m high blue wall', 'No. 7, St. Mary\'s side', 'Ring twice/hoot once']) expect(checkGateWords({ ...base, look }, { road: true }), look).toHaveProperty('words')
    // A full stop with its space forgotten is no address
    expect(checkGateWords({ ...base, look: 'Hoot twice.Blue gate' }, { road: true })).toMatchObject({ words: { look: 'Hoot twice. Blue gate' } })
  })
})

describe('the road\'s two ends', () => {
  it('Accra, and a town past the gate: a big one near enough, else the nearest', () => {
    expect(roadEnds({ lat: 6.2036, lng: 0.0891 })).toEqual({ from: 'Accra', to: 'Akosombo' })
    expect(roadEnds({ lat: 7.12, lng: 0.59 })).toEqual({ from: 'Accra', to: 'Kete Krachi' })
    expect(roadEnds({ lat: 5.56, lng: -0.2 }).from).not.toBe('Accra')
    expect(endChoices({ lat: 6.2, lng: 0.09 })).toContain('Accra')
  })
  it('the page opens the way the partner told it, unless the guest starts nearer the other end', () => {
    const g = { ...base, ends: [{ name: 'Accra', lat: 5.56, lng: -0.2 }, { name: 'Akosombo', lat: 6.3, lng: 0.05 }] }
    expect(opensTurned(g, null)).toBe(false)
    expect(opensTurned(g, { lat: 5.6, lng: -0.19 })).toBe(false)
    expect(opensTurned(g, { lat: 6.29, lng: 0.06 })).toBe(true)
    // Between the two, and a gate with one end: as it was told
    expect(opensTurned(g, { lat: 5.95, lng: -0.07 })).toBe(false)
    expect(opensTurned({ ...g, to: null }, { lat: 6.29, lng: 0.06 })).toBe(false)
  })
  it('a town\'s own point isn\'t a gate', () => {
    expect(isTownPoint({ lat: 6.2959, lng: 0.051 })).toBe(true)
    expect(isTownPoint({ lat: 6.2036, lng: 0.0891 })).toBe(false)
  })
})

it('reads a pin as it is pasted from a maps app', () => {
  expect(readGatePin('6.20361, 0.08912')).toEqual({ lat: 6.20361, lng: 0.08912 })
  expect(readGatePin('https://www.google.com/maps/dir/?api=1&destination=6.20361%2C-0.08912')).toEqual({ lat: 6.20361, lng: -0.08912 })
  expect([readGatePin('near the station'), readGatePin('99.123, 0.123'), readGatePin('6, 0')]).toEqual([null, null, null])
})
