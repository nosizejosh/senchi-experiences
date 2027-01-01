/**
 * Ticket holders in a hunt (#1336, D524). Pure: which team each ticket is in,
 * how many can still buy once the hunt is opened, and the words an open
 * hunt's players say yes to. Unit-tested in tests/unit/trails/hunt-seats.test.ts.
 */
import { cleanFirstName } from '../../../groups/shared/utils/groupPlan'
import { HUNT_SAFETY, HUNT_SAFETY_VERSION } from './hunt'

/* ----- 18 and over (D383) ----- */

/** What somebody says yes to the first time they join an open hunt. Change a word and change the version: the day and the version are kept with their yes */
export const HUNT_ADULT_VERSION = 'hunt-adult-2027-01-01'
export const HUNT_ADULT_WORDS = [
  'Anyone can buy a ticket for this hunt, so everyone who plays says this for themselves.',
  'By tapping yes you confirm that you are 18 or over today.'
] as const

/** The safety lines of a hunt open to anyone: nobody under 18 is in it, so the line about them goes */
export const HUNT_OPEN_SAFETY_VERSION = 'hunt-open-2027-01-01'
export const HUNT_OPEN_SAFETY: readonly string[] = HUNT_SAFETY.filter(l => !l.includes('under 18'))
export const huntSafety = (open: boolean): { version: string, lines: readonly string[] } => open ? { version: HUNT_OPEN_SAFETY_VERSION, lines: HUNT_OPEN_SAFETY } : { version: HUNT_SAFETY_VERSION, lines: HUNT_SAFETY }

/* ----- A place on a team for every ticket ----- */

export interface Seated { booking: string, team: string, seats: number }
/**
 * Puts bookings in teams, beside whoever is there already. The biggest first,
 * each whole where there is most room, so friends are together and the teams
 * come out even; one that fits nowhere whole is split as evenly as it can be.
 * Then nobody is left alone in a team while another has room. Seats nobody
 * has room for are left out: the caller counts.
 */
export function seatTeams(bookings: Array<{ booking: string, seats: number }>, teams: Array<{ id: string, taken: number }>, teamPeople: number): Seated[] {
  const now = teams.map(t => ({ id: t.id, people: t.taken }))
  const room = (t: { people: number }) => Math.max(0, teamPeople - t.people)
  const byRoom = () => [...now].sort((a, b) => room(b) - room(a))
  const out: Seated[] = []
  const put = (booking: string, t: { id: string, people: number }, seats: number) => {
    t.people += seats
    const had = out.find(o => o.booking === booking && o.team === t.id)
    if (had) had.seats += seats
    else out.push({ booking, team: t.id, seats })
  }
  for (const b of [...bookings].sort((x, y) => y.seats - x.seats)) {
    for (let left = b.seats; left > 0;) {
      const order = byRoom()
      if (!order[0] || !room(order[0])) break
      // The fewest teams that hold them, and an even share in each
      let held = 0
      const need = order.findIndex(t => (held += room(t)) >= left) + 1 || order.length
      const seats = Math.min(room(order[0]), Math.ceil(left / need))
      put(b.booking, order[0], seats)
      left -= seats
    }
  }
  for (const one of out.filter(o => o.seats === 1)) {
    const at = now.find(t => t.id === one.team)!
    if (at.people !== 1) continue
    const to = byRoom().find(t => t !== at && t.people > 0 && room(t))
    if (!to) continue
    at.people = 0
    out.splice(out.indexOf(one), 1)
    put(one.booking, to, 1)
  }
  return out
}

/**
 * Whoever a cancelled booking left alone on a team joins the people on the
 * emptiest other one with room, as new tickets do; no room anywhere, they stay.
 */
export function joinLone(people: Array<{ id: string, team: string }>, teamPeople: number): Array<{ id: string, team: string }> {
  const at = new Map(people.map(p => [p.id, p.team]))
  const out: Array<{ id: string, team: string }> = []
  for (const p of people) {
    const size = (team: string) => [...at.values()].filter(t => t === team).length
    if (size(at.get(p.id)!) !== 1) continue
    const to = [...new Set(at.values())].filter(t => t !== at.get(p.id) && size(t) < teamPeople).sort((a, b) => size(a) - size(b))[0]
    if (!to) continue
    at.set(p.id, to)
    out.push({ id: p.id, team: to })
  }
  return out
}

/**
 * The most the day takes once its hunt is opened: what its teams hold and its
 * marshals look after, never more than it was sold with and never fewer than
 * have paid. Whoever stands at a crossing stays there (D386).
 */
export function ticketRoom(h: { most: number, teams: number, marshals: number, atRoad: boolean, sold: number }, rules: { teamPeople: number, peoplePerMarshal: number }): number {
  return Math.max(h.sold, Math.min(h.most, h.teams * rules.teamPeople, (h.marshals - (h.atRoad ? 1 : 0)) * rules.peoplePerMarshal))
}

/** What their team calls them: a first name as a shared plan has it, and nothing a stranger on their team could follow or ring */
export function cleanPlayerName(raw: unknown): string | null {
  const s = cleanFirstName(raw)
  return s && /^\p{L}[\p{L}\p{M} '’-]*\.?$/u.test(s) ? s : null
}

/* ----- The link ----- */

/** /hunt/<this>: a booking's own link into its hunt, for everyone on it. Its code, then a signature (huntEntry.ts) */
export const HUNT_ENTRY = /^([A-Z]{2,6}-[A-HJ-NP-Z2-9]{6})\.([\w-]{22})$/
