import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { cleanPlayerName, HUNT_ADULT_WORDS, HUNT_ADULT_VERSION, HUNT_OPEN_SAFETY, huntSafety, joinLone, seatTeams, ticketRoom } from '../../../layers/trails/shared/utils/huntSeats'
import { HUNT_SAFETY, HUNT_SAFETY_VERSION } from '../../../layers/trails/shared/utils/hunt'

const teams = (...taken: number[]) => taken.map((n, i) => ({ id: `t${i + 1}`, taken: n }))
/** People in each team once seated */
const sizes = (out: Array<{ team: string, seats: number }>, was: Array<{ id: string, taken: number }>) => was.map(t => t.taken + out.filter(o => o.team === t.id).reduce((n, o) => n + o.seats, 0))

describe('a team for every ticket (#1336)', () => {
  it('friends of one booking are together, and the teams come out even', () => {
    const t = teams(0, 0, 0)
    const out = seatTeams([{ booking: 'two', seats: 2 }, { booking: 'four', seats: 4 }, { booking: 'three', seats: 3 }], t, 4)
    expect(out).toHaveLength(3)
    expect(sizes(out, t).sort()).toEqual([2, 3, 4])
  })
  it('people on their own go where there is most room, and nobody is left alone', () => {
    const t = teams(0, 0)
    expect(sizes(seatTeams([{ booking: 'pair', seats: 2 }, { booking: 'one', seats: 1 }], t, 4), t)).toEqual([3, 0])
    const u = teams(0, 0, 0)
    expect(sizes(seatTeams([{ booking: 'a', seats: 4 }, { booking: 'b', seats: 2 }, { booking: 'c', seats: 1 }, { booking: 'd', seats: 1 }], u, 4), u)).toEqual([4, 2, 2])
  })
  it('a booking bigger than a team is split, and never left one and the rest when it can be helped', () => {
    const t = teams(0, 0)
    const out = seatTeams([{ booking: 'five', seats: 5 }], t, 4)
    expect(sizes(out, t).sort()).toEqual([2, 3])
  })
  it('friends are split only when no team has room for them all', () => {
    const t = teams(3, 3, 2)
    expect(seatTeams([{ booking: 'late', seats: 2 }], t, 4)).toEqual([{ booking: 'late', team: 't3', seats: 2 }])
    expect(sizes(seatTeams([{ booking: 'late', seats: 3 }], t, 4), t)).toEqual([3, 3, 4].map((n, i) => n + [1, 0, 0][i]!))
  })
  it('never more in a team than it takes, and says who found no place', () => {
    const t = teams(4, 3)
    const out = seatTeams([{ booking: 'late', seats: 2 }], t, 4)
    expect(sizes(out, t)).toEqual([4, 4])
  })
  it('whoever a cancelled booking leaves alone joins others with room', () => {
    const on = (...t: string[]) => t.map((team, i) => ({ id: `p${i}`, team }))
    expect(joinLone(on('a', 'b', 'b', 'b', 'c', 'c'), 4)).toEqual([{ id: 'p0', team: 'c' }])
    expect(joinLone(on('a', 'b'), 4)).toEqual([{ id: 'p0', team: 'b' }])
    expect(joinLone(on('a', 'b', 'b', 'b', 'b'), 4)).toEqual([])
    expect(joinLone(on('a', 'a', 'b', 'b'), 4)).toEqual([])
  })
  it('holds for any mix that fits', () => {
    let seed = 7
    const rand = (n: number) => (seed = seed * 48271 % 2147483647) % n
    for (let i = 0; i < 400; i++) {
      const count = 2 + rand(5)
      const t = teams(...Array.from({ length: count }, () => 0))
      const bookings: Array<{ booking: string, seats: number }> = []
      let left = count * 4
      while (left > 0 && bookings.length < 20) {
        const seats = Math.min(left, 1 + rand(6))
        bookings.push({ booking: `b${bookings.length}`, seats })
        left -= seats
      }
      const out = seatTeams(bookings, t, 4)
      expect(Math.max(...sizes(out, t)), JSON.stringify(bookings)).toBeLessThanOrEqual(4)
      for (const b of bookings) expect(out.filter(o => o.booking === b.booking).reduce((n, o) => n + o.seats, 0), JSON.stringify(bookings)).toBe(b.seats)
    }
  })
})

describe('how many can still buy once it is opened', () => {
  it('what its teams hold and its marshals look after, whichever is less, and never more than it was sold with', () => {
    expect(ticketRoom({ most: 24, teams: 4, marshals: 3, atRoad: false, sold: 9 }, { teamPeople: 4, peoplePerMarshal: 6 })).toBe(16)
    expect(ticketRoom({ most: 24, teams: 6, marshals: 3, atRoad: true, sold: 9 }, { teamPeople: 4, peoplePerMarshal: 6 })).toBe(12)
    expect(ticketRoom({ most: 10, teams: 6, marshals: 5, atRoad: false, sold: 9 }, { teamPeople: 4, peoplePerMarshal: 6 })).toBe(10)
  })
  it('never fewer than have paid', () => expect(ticketRoom({ most: 24, teams: 3, marshals: 1, atRoad: false, sold: 9 }, { teamPeople: 4, peoplePerMarshal: 6 })).toBe(9))
})

describe('18 and over (D383)', () => {
  it('the wording has a version, kept with each yes: change a word and change it', () => {
    expect(HUNT_ADULT_VERSION).toBe('hunt-adult-2027-01-01')
    expect(HUNT_ADULT_WORDS).toEqual(['Anyone can buy a ticket for this hunt, so everyone who plays says this for themselves.', 'By tapping yes you confirm that you are 18 or over today.'])
  })
  it('an open hunt has nobody under 18, so its safety lines say nothing of them', () => {
    expect(HUNT_OPEN_SAFETY.join(' ')).not.toContain('18')
    expect(huntSafety(false)).toEqual({ version: HUNT_SAFETY_VERSION, lines: HUNT_SAFETY })
    expect(huntSafety(true).lines).toEqual(HUNT_SAFETY.filter(l => !l.includes('18')))
    expect(huntSafety(true).version).not.toBe(HUNT_SAFETY_VERSION)
  })
  it('a phone gets its key only with the yes: one write, in one place', () => {
    const s = readFileSync('layers/trails/server/utils/huntEntry.ts', 'utf8')
    expect(s.match(/tokenHash: hashToken\(/g)).toHaveLength(1)
    expect(s).toMatch(/adultAt: now, adultVersion: HUNT_ADULT_VERSION[^}]*tokenHash: hashToken\(|tokenHash: hashToken\([^}]*adultAt: now, adultVersion: HUNT_ADULT_VERSION/)
  })
})

describe('what a team calls somebody: strangers may be in it', () => {
  it.each([['  Yaa ', 'Yaa'], ['Nana  Kwame', 'Nana Kwame'], ['Adjoa-Mansa', 'Adjoa-Mansa'], ['Zoë', 'Zoë'], ['Kofi B.', 'Kofi B.']])('%s', (typed, name) => expect(cleanPlayerName(typed)).toBe(name))
  it.each(['', ' ', 'www.example.com', 'shop.gh', 'Yaa 0244123456', 'a@b.co', 'x'.repeat(31), 7, null])('%s is not a name', v => expect(cleanPlayerName(v)).toBeNull())
})
