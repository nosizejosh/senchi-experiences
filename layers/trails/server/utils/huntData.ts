import { randomInt } from 'node:crypto'
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { groupMember, groupPlan, hunt, huntFind, huntPlayer, huntTeam, huntTicket, organization, product, trail } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { bump, groupPhone } from '../../../groups/server/utils/groupData'
import { faceLetters, GROUP_CODE } from '../../../groups/shared/utils/groupPlan'
import { cleanTeamName, drawnAt, HUNT_CHECKS, huntBlockers, newWords, nextFindAt, plainWord, type HuntPlan, type HuntState, type HuntTreasure, type Marshal } from '../../shared/utils/hunt'
import { HUNT_RULES, type HuntRules } from '../../shared/utils/huntRules'
import { huntSafety, ticketRoom } from '../../shared/utils/huntSeats'
import { momentWords, startsAt } from '../../shared/utils/huntTicket'
import { TRAIL_RULES } from '../../shared/utils/trailRules'
import { EMPTY_TRAIL, type TrailDoc, type TreasureKind } from '../../shared/utils/trail'
import { stateOf, type HuntRow } from './huntPeople'
import { matchSeatsOf, type HuntPerson } from './huntEntry'
import { capDay, lockDay, slotsFollow, ticketCounts } from './huntTicketSettle'
import { sponsorOf } from './sponsorData'
import { guestMark, type SponsorMark } from '../../shared/utils/sponsor'

/**
 * Go hunts (#934, D383, D386): 82Brands opens a hunt from a finished trail,
 * for one shared plan, whose members play it, or for a public hunt's ticket
 * holders (#1336, D524). The server keeps the clock,
 * the words and the finds. What a player's phone is given is `huntView()`
 * and nothing else.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
const refuse = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })
const treasuresOf = (h: Pick<HuntRow, 'treasures'>) => h.treasures as unknown as HuntTreasure[]
/** Hunts that stand: not called off, and not over */
const stillOn = and(isNull(hunt.stoppedAt), sql`${hunt.endsAt} > now()`)
const standing = (groupId: string) => and(eq(hunt.groupId, groupId), stillOn)
const bumpHunt = (db: Db | Tx, id: string) => db.update(hunt).set({ version: sql`${hunt.version} + 1` }).where(eq(hunt.id, id))

export interface HuntView {
  version: number
  state: HuntState
  title: string
  startsAt: string
  endsAt: string
  /** The server's clock as this was made: a phone's may be wrong */
  now: string
  waitMinutes: number
  /** How long a clip may be (#1337) */
  clipSeconds: number
  teamPeople: number
  /** How many treasures there are */
  total: number
  prize: string | null
  stoppedReason: string | null
  /** Who to call, until it ends */
  marshals: Marshal[]
  crossing: string | null
  /** Where nobody goes, in the marshals' words */
  keepAway: string | null
  /** Open to anyone with a ticket: strangers see how many are in another team, never who */
  open: boolean
  /** What each player says yes to before their finds count */
  safety: readonly string[]
  /** In the lobby and under the result, where D518 allows one */
  sponsor: SponsorMark | null
  /** `coming`: tickets on my own booking nobody has taken yet; `alone`: mine is its only one; `together`: all its people are on my team */
  me: { id: string, firstName: string, organiser: boolean, team: string | null, ready: boolean, coming: number, alone: boolean, together: boolean }
  teams: Array<{ id: string, idx: number, name: string, /** In it now, and tickets still to be taken */ here: number, coming: number, people: Array<{ id: string, firstName: string, face: string, ready: boolean }>, finds: Array<{ treasure: string, at: string }> }>
  /** In the plan and in no team yet */
  waiting: Array<{ id: string, firstName: string, face: string }>
  /** Nothing before the start: a hint is a head start. `found` once my team has it, and for everyone when it's over */
  treasures: Array<{ id: string, x: number, y: number, hint: string, found: { name: string, kind: TreasureKind, story: string, photo: { src: string, alt: string, credit?: string } | null, audio: string | null } | null }>
  /** How far the drawing reaches, in metres, roughly */
  across: number
  /** When my team's next find counts; null: now */
  nextFindAt: string | null
}

/** What one member sees. Built field by field: nothing of the hunt goes out by being spread (tests/unit/trails/hunt.test.ts) */
export async function huntView(h: HuntRow, me: HuntPerson): Promise<HuntView> {
  const db = getAdminDB()
  const open = !!h.ticketId
  const [teams, players, finds, members] = await Promise.all([
    db.select().from(huntTeam).where(eq(huntTeam.huntId, h.id)).orderBy(asc(huntTeam.idx)),
    db.select({ id: huntPlayer.id, teamId: huntPlayer.teamId, memberId: huntPlayer.memberId, bookingId: huntPlayer.bookingId, firstName: huntPlayer.firstName, adultAt: huntPlayer.adultAt, readyAt: huntPlayer.readyAt }).from(huntPlayer).where(eq(huntPlayer.huntId, h.id)).orderBy(asc(huntPlayer.adultAt)),
    db.select().from(huntFind).where(eq(huntFind.huntId, h.id)).orderBy(asc(huntFind.foundAt)),
    h.groupId ? db.select({ id: groupMember.id, firstName: groupMember.firstName }).from(groupMember).where(and(eq(groupMember.groupId, h.groupId), isNull(groupMember.leftAt))).orderBy(asc(groupMember.createdAt)) : []
  ])
  // Everyone somebody is, under the id the page knows them by: a member's, or a ticket holder's place
  const everyone = open ? players.filter(p => p.adultAt).map(p => ({ id: p.id, firstName: p.firstName ?? 'Guest' })) : members
  const placeOf = (id: string) => players.find(p => (open ? p.id : p.memberId) === id)
  const now = Date.now()
  const state = stateOf(h, now)
  const rules = h.rules as unknown as HuntRules
  const person = (m: { id: string, firstName: string }) => ({ id: m.id, firstName: m.firstName, face: faceLetters(m.firstName, seen.map(x => x.firstName)) })
  const mine = placeOf(me.id)
  // A stranger's name is for their own team alone
  const seen = open ? everyone.filter(x => placeOf(x.id)?.teamId === mine?.teamId) : everyone
  const myFinds = finds.filter(f => f.teamId === mine?.teamId)
  const showing = state === 'on' || state === 'over'
  const drawing = drawnAt(treasuresOf(h))
  return {
    version: h.version,
    state,
    title: h.title,
    startsAt: h.startsAt.toISOString(),
    endsAt: h.endsAt.toISOString(),
    now: new Date(now).toISOString(),
    waitMinutes: rules.waitMinutes,
    clipSeconds: (await rulesNow(TRAIL_RULES)).clipSeconds,
    teamPeople: rules.teamPeople,
    total: h.treasures.length,
    prize: h.prize,
    stoppedReason: h.stoppedReason,
    marshals: state === 'soon' || state === 'on' ? h.marshals.map(m => ({ name: m.name, phone: m.phone })) : [],
    crossing: state === 'soon' || state === 'on' ? h.crossingMarshal : null,
    keepAway: state === 'soon' || state === 'on' ? h.keepAway : null,
    open,
    safety: huntSafety(open).lines,
    sponsor: state === 'soon' || state === 'over' ? guestMark(await sponsorOf({ hunt: h.id }, state === 'soon' ? 'lobby' : 'result')) : null,
    me: {
      id: me.id,
      firstName: me.firstName,
      organiser: me.organiser,
      team: mine?.teamId ?? null,
      ready: !!mine?.readyAt,
      coming: open ? players.filter(p => p.bookingId === me.bookingId && !p.adultAt).length : 0,
      alone: open && players.filter(p => p.bookingId === me.bookingId).length === 1,
      together: open && players.filter(p => p.bookingId === me.bookingId).every(p => p.teamId === mine?.teamId)
    },
    teams: teams.map(t => ({
      id: t.id,
      idx: t.idx,
      name: t.name,
      here: everyone.filter(m => placeOf(m.id)?.teamId === t.id).length,
      coming: open ? players.filter(p => p.teamId === t.id && !p.adultAt).length : 0,
      people: seen.flatMap((m) => {
        const p = placeOf(m.id)
        return p?.teamId === t.id ? [{ ...person(m), ready: !!p.readyAt }] : []
      }),
      finds: finds.filter(f => f.teamId === t.id).map(f => ({ treasure: f.treasure, at: f.foundAt.toISOString() }))
    })),
    waiting: open ? [] : members.filter(m => !placeOf(m.id)).map(person),
    treasures: showing
      ? treasuresOf(h).map((x) => {
          const spot = drawing.spots.find(s => s.id === x.id)!
          return {
            id: x.id,
            x: spot.x,
            y: spot.y,
            hint: x.hint,
            found: state === 'over' || myFinds.some(f => f.treasure === x.id)
              ? { name: x.name, kind: x.kind, story: x.story, photo: x.photo, audio: x.audio }
              : null
          }
        })
      : [],
    across: showing ? drawing.across : 0,
    nextFindAt: state === 'on' ? nextFindAt(myFinds.map(f => ({ at: f.foundAt })), rules.waitMinutes, now)?.toISOString() ?? null : null
  }
}

/* ----- What a member does ----- */

export type HuntAct =
  | { do: 'team', team: string }
  | { do: 'ready', yes: number }
  | { do: 'name', name: string }
  | { do: 'move', member: string, team: string }
  | { do: 'word', word: string }

const closed = (s: HuntState) => s === 'off' ? refuse(409, 'This hunt was called off.') : s === 'over' ? refuse(409, 'This hunt is over.') : null

/**
 * Guessing (D386): five words that are on no card, within five minutes, and
 * the team waits five from the last one. While it waits nothing is looked at,
 * so a right guess counts for no more than a wrong one. Kept in memory, like
 * every limit here: one server, and a restart only forgives.
 */
const TRIES = 5
const TRIES_MS = 300_000
const misses = new Map<string, number[]>()
const guessing = (teamId: string, now: number) => (misses.get(teamId) ?? []).filter(t => now - t < TRIES_MS).length >= TRIES
function missed(teamId: string, now: number) {
  if (misses.size > 2000) for (const [k, v] of misses) if (now - v.at(-1)! >= TRIES_MS) misses.delete(k)
  const recent = (misses.get(teamId) ?? []).filter(t => now - t < TRIES_MS)
  // The fifth holds the team for the whole five minutes, not until the first one is old
  misses.set(teamId, recent.length + 1 >= TRIES ? Array.from({ length: TRIES }, () => now) : [...recent, now])
}

/** One more clip shared from it: a number alone. No version, event or log line, and the row's own time stays as it was: each would say when (#1337, D526) */
export async function countClip(h: HuntRow): Promise<void> {
  if (!['on', 'over'].includes(stateOf(h))) throw refuse(409, 'There is nothing to count yet.')
  await getAdminDB().update(hunt).set({ clipsShared: sql`coalesce(${hunt.clipsShared}, 0) + 1`, updatedAt: sql`${hunt.updatedAt}` }).where(eq(hunt.id, h.id))
}

/** One thing a member does. Every change is made under the hunt's row, so two phones in a team can't both find the same card, or find two at once */
export async function huntAct(h: HuntRow, me: HuntPerson, a: HuntAct): Promise<{ ok: true, found?: string }> {
  const db = getAdminDB()
  return await db.transaction(async (tx) => {
    const [row] = await tx.select().from(hunt).where(eq(hunt.id, h.id)).for('update')
    if (!row) throw refuse(404, 'This hunt isn\'t here any more.')
    // Under the lock: leaving takes it too, so nobody is put back in a team they just left
    const open = !!row.ticketId
    if (!open && !await tx.$count(groupMember, and(eq(groupMember.id, me.id), isNull(groupMember.leftAt)))) throw refuse(401, 'Join the plan first.')
    const now = new Date()
    const state = stateOf(row, now.getTime())
    const shut = closed(state)
    if (shut) throw shut
    const rules = row.rules as unknown as HuntRules
    const [mine] = await tx.select().from(huntPlayer).where(and(eq(huntPlayer.huntId, row.id), eq(open ? huntPlayer.id : huntPlayer.memberId, me.id))).limit(1)
    // A ticket's place is there before anyone takes it, and goes when its booking is cancelled
    if (open && !mine?.adultAt) throw refuse(401, 'Take your place from your booking\'s link first.')

    /** Puts someone in a team; changing team stops at the start, joining a first one never does */
    const place = async (memberId: string, teamId: string) => {
      const [t] = await tx.select({ id: huntTeam.id }).from(huntTeam).where(and(eq(huntTeam.id, teamId), eq(huntTeam.huntId, row.id))).limit(1)
      if (!t) throw refuse(404, 'That team isn\'t in this hunt.')
      const [had] = memberId === me.id ? [mine] : await tx.select().from(huntPlayer).where(and(eq(huntPlayer.huntId, row.id), eq(huntPlayer.memberId, memberId))).limit(1)
      if (had?.teamId === teamId) return
      if (had && state === 'on') throw refuse(409, 'The hunt has started, so teams stay as they are.')
      if (await tx.$count(huntPlayer, eq(huntPlayer.teamId, teamId)) >= rules.teamPeople) throw refuse(409, `That team is full: ${rules.teamPeople} people at most.`)
      if (had) await tx.update(huntPlayer).set({ teamId }).where(eq(huntPlayer.id, had.id))
      else await tx.insert(huntPlayer).values({ huntId: row.id, teamId, memberId })
    }

    let found: string | undefined
    switch (a.do) {
      case 'team':
        await place(me.id, a.team)
        break
      case 'move': {
        if (!me.organiser) throw refuse(403, 'Only the organisers can move someone.')
        const [m] = await tx.select({ id: groupMember.id }).from(groupMember).where(and(eq(groupMember.id, a.member), eq(groupMember.groupId, row.groupId!), isNull(groupMember.leftAt))).limit(1)
        if (!m) throw refuse(404, 'They aren\'t in this plan.')
        await place(m.id, a.team)
        break
      }
      case 'name': {
        if (!mine) throw refuse(409, 'Join a team first.')
        const name = cleanTeamName(a.name)
        if (!name) throw refuse(422, 'Use 2 to 24 letters or numbers, and no links.')
        const others = await tx.select({ id: huntTeam.id, name: huntTeam.name }).from(huntTeam).where(eq(huntTeam.huntId, row.id))
        if (others.some(t => t.id !== mine.teamId && t.name.toLowerCase() === name.toLowerCase())) throw refuse(409, 'Another team has that name.')
        await tx.update(huntTeam).set({ name }).where(eq(huntTeam.id, mine.teamId))
        break
      }
      case 'ready':
        if (!mine) throw refuse(409, 'Join a team first.')
        if (a.yes !== huntSafety(open).lines.length) throw refuse(422, 'Say yes to every line first.')
        if (!mine.readyAt) await tx.update(huntPlayer).set({ readyAt: now, safetyVersion: huntSafety(open).version }).where(eq(huntPlayer.id, mine.id))
        break
      case 'word': {
        if (state === 'soon') throw refuse(409, 'It hasn\'t started yet.')
        if (!mine) throw refuse(409, 'Join a team first.')
        if (!mine.readyAt) throw refuse(409, 'Say yes to the safety lines first.')
        const finds = await tx.select({ treasure: huntFind.treasure, at: huntFind.foundAt }).from(huntFind).where(eq(huntFind.teamId, mine.teamId))
        // Before the word is looked at: whether it's right would be worth knowing while a team waits
        const next = nextFindAt(finds, rules.waitMinutes, now.getTime())
        if (next) throw refuse(409, `Your next find counts from ${next.toISOString().slice(11, 16)}. Keep the word and type it then.`)
        if (guessing(mine.teamId, now.getTime())) throw refuse(429, 'That\'s a lot of tries. Wait five minutes, then read the card again.')
        const typed = plainWord(a.word)
        const t = treasuresOf(row).find(x => plainWord(x.word) === typed)
        if (!t) {
          // Counted for the team, whoever's phone it is
          missed(mine.teamId, now.getTime())
          throw refuse(422, 'That isn\'t on a card in this hunt. Check the word and the number.')
        }
        if (finds.some(f => f.treasure === t.id)) throw refuse(409, 'Your team has that one already.')
        await tx.insert(huntFind).values({ huntId: row.id, teamId: mine.teamId, treasure: t.id, memberId: open ? null : me.id, foundAt: now })
        found = t.id
      }
    }
    await bumpHunt(tx, row.id)
    return { ok: true, ...(found ? { found } : {}) }
  })
}

/* ----- 82Brands opens, prints and calls off ----- */

export interface HuntTrail { id: string, product: string, host: string, title: string, published: boolean, treasures: Array<{ id: string, name: string, hint: string, byWater: boolean }> }
/** Trails a hunt can be made from: any on foot with enough treasures, published or not */
export async function huntTrails(): Promise<HuntTrail[]> {
  const rows = await getAdminDB().select({ id: product.id, product: product.name, host: organization.name, draft: trail.draft, live: trail.live })
    .from(trail).innerJoin(product, eq(product.id, trail.productId)).innerJoin(organization, eq(organization.id, product.organizationId)).orderBy(asc(organization.name), asc(product.name))
  return rows.flatMap((r) => {
    const doc = (r.draft as TrailDoc | null) ?? EMPTY_TRAIL
    return doc.mode === 'walk' && doc.treasures.length
      ? [{ id: r.id, product: r.product, host: r.host, title: doc.title || r.product, published: !!r.live, treasures: doc.treasures.map(t => ({ id: t.id, name: t.name, hint: t.hint, byWater: t.byWater })) }]
      : []
  })
}

/** Public hunts that are going ahead and nobody has opened yet, for the form */
export async function huntsToOpen(): Promise<Array<{ id: string, product: string, title: string, when: string, sold: number, prize: string | null }>> {
  const db = getAdminDB()
  const rows = await db.select({ t: huntTicket, title: product.name }).from(huntTicket).innerJoin(product, eq(product.id, huntTicket.productId))
    .where(and(eq(huntTicket.status, 'going'), sql`${huntTicket.onDate} >= current_date`, sql`not exists (select 1 from hunt h where h.ticket_id = ${huntTicket.id})`)).orderBy(asc(huntTicket.onDate))
  return await Promise.all(rows.map(async ({ t, title }) => {
    const { sold, held } = await ticketCounts(db, t)
    return { id: t.id, product: t.productId, title, when: momentWords(startsAt(t.onDate, t.starts)), sold: sold + held, prize: t.prize }
  }))
}

/** For a shared plan (`plan`, its link), or for a public hunt's ticket holders (`ticket`): its trail, day and times are then the ticket's */
export interface HuntAsk { trail: string, plan: string, ticket: string | null, uses: string[], title: string, date: string, from: string, to: string, teams: number, marshals: Marshal[], crossing: { none: true } | { marshal: string } | null, keepAway: string, prize: string, checks: string[] }

/** What the form asks for, checked against today's rules: the hunt that would be made, and what still stops it */
async function weigh(asked: HuntAsk) {
  const db = getAdminDB()
  const rules = await rulesNow(HUNT_RULES)
  const [sale] = asked.ticket ? await db.select({ t: huntTicket, opened: sql<boolean>`exists (select 1 from hunt h where h.ticket_id = ${huntTicket.id})` }).from(huntTicket).where(eq(huntTicket.id, asked.ticket)).limit(1) : []
  if (asked.ticket && !sale) throw refuse(404, 'That public hunt isn\'t here any more.')
  const ticket = sale?.t ?? null
  const ask: HuntAsk = ticket ? { ...asked, plan: '', trail: ticket.productId, date: ticket.onDate, from: ticket.starts, to: ticket.ends } : asked
  const [t] = await db.select({ draft: trail.draft }).from(trail).where(eq(trail.productId, ask.trail)).limit(1)
  if (!t) throw refuse(404, 'That trail isn\'t here any more.')
  const doc = t.draft as unknown as TrailDoc
  const code = /([a-hjkmnp-z2-9]{12})(?:[/?#]|$)/.exec(ask.plan.trim())?.[1] ?? ''
  const [g] = GROUP_CODE.test(code) ? await db.select().from(groupPlan).where(and(eq(groupPlan.code, code), isNull(groupPlan.forgottenAt))).limit(1) : []
  const counts = ticket ? await ticketCounts(db, ticket) : null
  // Somebody paying this minute may be in it
  const joined = counts ? counts.sold + counts.held : g ? await db.$count(groupMember, and(eq(groupMember.groupId, g.id), isNull(groupMember.leftAt))) : 0
  const people = g ? Math.max(g.plan.guests, joined) : joined
  const marshals = ask.marshals.map(m => ({ name: m.name.replace(/\s+/g, ' ').trim(), phone: groupPhone(m.phone) ?? '' }))
  const plan: HuntPlan = { trail: doc, uses: ask.uses, date: ask.date, from: ask.from, to: ask.to, teams: ask.teams, people, marshals: marshals.filter(m => m.name.length >= 2 && m.phone).map(m => m.name), crossing: ask.crossing, checks: ask.checks, now: new Date() }
  const blockers = huntBlockers(plan, rules)
  if (ticket) {
    if (sale!.opened) blockers.unshift('This hunt is open already')
    else if (ticket.status === 'on_sale') blockers.unshift(`Whether it goes ahead is decided on ${momentWords(ticket.decideAt)}: open it after that`)
    else if (ticket.status !== 'going') blockers.unshift('This hunt isn\'t going ahead')
  }
  else if (!g) blockers.unshift('Paste the link of the group\'s shared plan')
  else if (await db.$count(hunt, standing(g.id))) blockers.unshift('This plan has a hunt already: call that one off first')
  else if (ask.date && (ask.date < g.onDate || ask.date > g.endsOn)) blockers.push('That day isn\'t in the group\'s trip')
  if (ask.title.trim().length < 3) blockers.unshift('Give the hunt a name')
  if (marshals.some(m => m.name.length < 2 || !m.phone)) blockers.push('Give each marshal a name and a phone number')
  return { ask, blockers, rules, doc, group: g ?? null, ticket, people, joined, marshals }
}
export async function checkHunt(ask: HuntAsk) {
  const w = await weigh(ask)
  return { blockers: w.blockers, people: w.people, joined: w.joined }
}

/** Opens it. The words are made here, once, and shown only to sys-admins */
export async function openHunt(asked: HuntAsk, userId: string): Promise<{ id: string }> {
  const w = await weigh(asked)
  const ask = w.ask
  if (w.blockers.length || (!w.group && !w.ticket)) throw createError({ statusCode: 422, statusMessage: 'Not ready to open', data: { blockers: w.blockers } })
  const used = w.doc.treasures.filter(t => ask.uses.includes(t.id))
  const words = newWords(used.length, n => randomInt(n))
  const treasures: HuntTreasure[] = used.map((t, i) => ({ id: t.id, kind: t.kind, name: t.name, hint: t.hint, story: t.story, photo: t.photo, audio: t.audio, lat: t.lat, lng: t.lng, word: words[i]! }))
  const db = getAdminDB()
  const id = await db.transaction(async (tx) => {
    // The plan's row, or the ticket's, so two people opening at once make one hunt
    if (w.ticket) {
      const [t] = await tx.select().from(huntTicket).where(eq(huntTicket.id, w.ticket.id)).for('update')
      if (t?.status !== 'going') throw refuse(409, 'This hunt isn\'t going ahead any more.')
      if (await tx.$count(hunt, eq(hunt.ticketId, t.id))) throw refuse(409, 'This hunt is open already.')
      // Nobody pays between this count and the places it leaves: no more can buy than its marshals and teams can take
      await lockDay(tx, t)
      const { sold, held } = await ticketCounts(tx, t)
      if (sold + held > w.people) throw refuse(409, `${sold + held} people have tickets now, not ${w.people}. Look at it again, then open it.`)
      await capDay(tx, t, ticketRoom({ most: t.most, teams: ask.teams, marshals: w.marshals.length, atRoad: !!ask.crossing && 'marshal' in ask.crossing, sold: sold + held }, w.rules), sold + held)
    }
    else {
      await tx.select({ id: groupPlan.id }).from(groupPlan).where(eq(groupPlan.id, w.group!.id)).for('update')
      if (await tx.$count(hunt, standing(w.group!.id))) throw refuse(409, 'This plan has a hunt already: call that one off first.')
    }
    const [h] = await tx.insert(hunt).values({
      groupId: w.group?.id ?? null,
      ticketId: w.ticket?.id ?? null,
      productId: ask.trail,
      title: ask.title.trim(),
      treasures: treasures as unknown as Array<Record<string, unknown>>,
      startsAt: startsAt(ask.date, ask.from),
      endsAt: startsAt(ask.date, ask.to),
      rules: w.rules,
      // Counted from nought from now on: a hunt before this has none, which isn't 0 (D518)
      clipsShared: 0,
      marshals: w.marshals,
      crossingMarshal: ask.crossing && 'marshal' in ask.crossing ? ask.crossing.marshal.trim() : null,
      keepAway: ask.keepAway.replace(/\s+/g, ' ').trim() || null,
      prize: ask.prize.trim() || null,
      checks: HUNT_CHECKS.map(c => c.key),
      createdBy: userId
    }).returning({ id: hunt.id })
    await tx.insert(huntTeam).values(Array.from({ length: ask.teams }, (_, idx) => ({ huntId: h!.id, idx, name: `Team ${idx + 1}` })))
    // The plan's page, open on their phones, shows the way in
    if (w.group) await bump(tx as never, w.group.id)
    return h!.id
  })
  if (w.ticket) {
    // After the day's places are let go (`matchSeatsOf()` says why); the job does it too, if this fails
    await matchSeatsOf(id).catch(() => null)
    await slotsFollow(w.ticket.productId)
  }
  await trace({ action: 'hunt.opened', userId, subject: { type: 'hunt', id }, facts: { title: ask.title.trim(), date: ask.date, from: ask.from, to: ask.to, teams: ask.teams, treasures: used.length, marshals: w.marshals.length, crossing: !!(ask.crossing && 'marshal' in ask.crossing), checks: ask.checks, ...(w.ticket ? { players: w.people } : {}) } })
  return { id }
}

/** Calls it off, before or while it's on; the players read why. The reason stays out of the audit log: it can name someone */
export async function stopHunt(id: string, reason: string, userId: string) {
  const why = reason.replace(/\s+/g, ' ').trim()
  if (why.length < 5 || why.length > 160) throw refuse(422, 'Say why, in 5 to 160 characters: the players read it.')
  const db = getAdminDB()
  const [of] = await db.select({ groupId: hunt.groupId, ticketId: hunt.ticketId, startsAt: hunt.startsAt }).from(hunt).where(eq(hunt.id, id)).limit(1)
  // Its ticket holders get their money back with it, so it is called off where that happens (D517)
  if (of?.ticketId && of.startsAt > new Date()) throw refuse(409, 'People have paid for this one: call it off under By the ticket, so that everyone is refunded too.')
  const done = of && await db.transaction(async (tx) => {
    // The plan before its hunt, the order leaving a plan takes them in
    if (of.groupId) await tx.select({ id: groupPlan.id }).from(groupPlan).where(eq(groupPlan.id, of.groupId)).for('update')
    const [h] = await tx.update(hunt).set({ stoppedAt: new Date(), stoppedReason: why, version: sql`${hunt.version} + 1` }).where(and(eq(hunt.id, id), stillOn)).returning({ id: hunt.id })
    if (h && of.groupId) await bump(tx as never, of.groupId)
    return !!h
  })
  if (!done) throw refuse(409, 'It is over or was called off already.')
  await trace({ action: 'hunt.stopped', userId, subject: { type: 'hunt', id } })
}

export interface HuntCard { name: string, hint: string, word: string, lat: number, lng: number }
export interface HuntForAdmin { id: string, title: string, state: HuntState, startsAt: string, endsAt: string, /** Its group's plan; for a hunt by the ticket its product, and no code */ plan: string, planCode: string | null, teams: Array<{ name: string, /** Taken, and tickets still to be */ people: number, coming: number, ready: number, finds: number }>, total: number, marshals: string[], stoppedReason: string | null }
/** Every hunt, newest first; no words and no numbers in the list */
export async function huntList(): Promise<HuntForAdmin[]> {
  const db = getAdminDB()
  const rows = await db.select({ h: hunt, code: groupPlan.code, plan: groupPlan.plan, themeSlug: groupPlan.themeSlug, product: product.name }).from(hunt).leftJoin(groupPlan, eq(groupPlan.id, hunt.groupId)).leftJoin(product, eq(product.id, hunt.productId)).orderBy(desc(hunt.startsAt)).limit(100)
  if (!rows.length) return []
  const ids = rows.map(r => r.h.id)
  const [teams, players, finds] = await Promise.all([
    db.select().from(huntTeam).where(inArray(huntTeam.huntId, ids)).orderBy(asc(huntTeam.idx)),
    db.select({ teamId: huntPlayer.teamId, readyAt: huntPlayer.readyAt, taken: sql<boolean>`(${huntPlayer.memberId} is not null or ${huntPlayer.adultAt} is not null)` }).from(huntPlayer).where(inArray(huntPlayer.huntId, ids)),
    db.select({ teamId: huntFind.teamId }).from(huntFind).where(inArray(huntFind.huntId, ids))
  ])
  return rows.map(({ h, code, plan, themeSlug, product: sold }) => ({
    id: h.id,
    title: h.title,
    state: stateOf(h),
    startsAt: h.startsAt.toISOString(),
    endsAt: h.endsAt.toISOString(),
    plan: h.ticketId ? sold ?? 'A public hunt' : plan?.name || themeSlug || '',
    planCode: code,
    teams: teams.filter(t => t.huntId === h.id).map(t => ({ name: t.name, people: players.filter(p => p.teamId === t.id && p.taken).length, coming: players.filter(p => p.teamId === t.id && !p.taken).length, ready: players.filter(p => p.teamId === t.id && p.readyAt).length, finds: finds.filter(f => f.teamId === t.id).length })),
    total: h.treasures.length,
    marshals: h.marshals.map(m => m.name),
    stoppedReason: h.stoppedReason
  }))
}
/** The cards to print, with where each goes */
export async function huntCards(id: string): Promise<{ title: string, startsAt: string, endsAt: string, crossing: string | null, marshals: Marshal[], keepAway: string | null, sponsor: SponsorMark | null, cards: HuntCard[] }> {
  const [h] = await getAdminDB().select().from(hunt).where(eq(hunt.id, id)).limit(1)
  if (!h) throw refuse(404, 'That hunt isn\'t here any more.')
  return { title: h.title, startsAt: h.startsAt.toISOString(), endsAt: h.endsAt.toISOString(), crossing: h.crossingMarshal, marshals: h.marshals, keepAway: h.keepAway, sponsor: await sponsorOf({ hunt: id }, 'cards'), cards: treasuresOf(h).map(t => ({ name: t.name, hint: t.hint, word: t.word, lat: t.lat, lng: t.lng })) }
}
