import { and, eq, inArray, isNull, sql, ne } from 'drizzle-orm'
import { groupAsk, groupComment, groupMember, groupPlan, groupQuestion, groupSuggestion, groupTraveller, groupVote, product, type GroupWish, type MemberFlight } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { z } from '../../../../../shared/app/utils/zod'
import { GROUP_CODE, buildOptions, changeWishes, cleanFirstName, questionOpen, settlePlan, wishLine, type GroupQuestionKind } from '../../../../shared/utils/groupPlan'
import { NOTE_MAX, wishesText } from '../../../../../booking/shared/utils/notes'
import { cleanNote } from '../../../../shared/utils/groupRoster'
import { GROUP_RULES } from '../../../../shared/utils/groupRules'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { checkSurprise, setClue } from '../../../../shared/utils/surprise'
import { allowAgain, letIn, notThisTime, setJoinBy } from '../../../utils/groupAsks'
import { trace } from '../../../../../activity/server/utils/trace'
import { dropOnLeave, payerFor } from '../../../../../booking/server/utils/splitPayment'
import { endSurpriseInAlbum } from '../../../../../memories/server/utils/memoryHonour'
import { arrivalMissing, cleanArrival } from '../../../../../catalogue/shared/utils/pickup'
import { PICKUP_RULES } from '../../../../../catalogue/shared/utils/plannerRules'
import { movedUntil } from '../../../../../organisers/shared/utils/organisers'
import { mayAdd } from '../../../../../organisers/server/utils/openTrips'
import { bookedDay, bump, changeRoster, checkPlan, endsOn, flightDay, groupPhone, keepPlanned, leaveGroup, linkedBooking, loadGroup, mayEdit, memberOf, newGroupCode, notFound, phoneKey, staysAmong, withRoster } from '../../../utils/groupData'

const SLUG = z.string().regex(/^[a-z0-9-]{2,80}$/)
const ID = z.string().uuid()
const action = z.discriminatedUnion('do', [
  z.object({ do: z.literal('vote'), question: ID, option: z.string().max(90) }),
  z.object({ do: z.literal('comment'), target: z.string().max(100), body: z.string().max(2000) }),
  z.object({ do: z.literal('uncomment'), comment: ID }),
  z.object({ do: z.literal('suggest'), product: SLUG }),
  z.object({ do: z.literal('leave') }),
  // Whether this trip's tour organiser may have my number (#892, D417)
  z.object({ do: z.literal('share'), on: z.boolean() }),
  z.object({ do: z.literal('ask'), stop: SLUG, kind: z.enum(['time', 'swap', 'keep']), times: z.array(z.string().max(5)).max(4).optional(), products: z.array(SLUG).max(3).optional(), closesAt: z.string().max(40).optional() }),
  z.object({ do: z.literal('settle'), question: ID, option: z.string().max(90) }),
  z.object({ do: z.literal('withdraw'), question: ID }),
  z.object({ do: z.literal('decide'), suggestion: ID, add: z.boolean() }),
  z.object({ do: z.literal('organiser'), member: ID }),
  z.object({ do: z.literal('plan'), version: z.number().int().min(1), plan: z.unknown(), wishes: z.unknown().optional() }),
  // What the group would like from its host (#868, D377), as { add, remove }, without touching the plan: the planner sends it as the organiser books
  z.object({ do: z.literal('wishes'), wishes: z.unknown() }),
  // Who is coming (#100, D176)
  // My own flight in or home (#644, D298); null takes it back
  z.object({ do: z.literal('flight'), way: z.enum(['in', 'out']), flight: z.object({ flight: z.string().max(12), at: z.string().max(5), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), people: z.number(), childSeats: z.number(), bags: z.number() }).nullable() }),
  // Who can join, and the people who ask (#1130, D428); taking someone out (#1065)
  z.object({ do: z.literal('door'), by: z.enum(['link', 'ask']) }),
  z.object({ do: z.literal('letin'), ask: ID }),
  z.object({ do: z.literal('notnow'), ask: ID }),
  z.object({ do: z.literal('allow'), ask: ID }),
  z.object({ do: z.literal('takeout'), member: ID }),
  z.object({ do: z.literal('coming') }),
  z.object({ do: z.literal('add'), firstName: z.string().max(60) }),
  z.object({ do: z.literal('drop'), person: ID }),
  z.object({ do: z.literal('choose'), person: ID, stop: SLUG, join: z.boolean() }),
  z.object({ do: z.literal('note'), person: ID, note: z.string().max(400) }),
  z.object({
    do: z.literal('surprise'),
    on: z.boolean(),
    forName: z.string().max(60).optional(),
    tease: z.string().max(400).optional(),
    wear: z.string().max(200).optional(),
    showDate: z.boolean().optional(),
    showPickup: z.boolean().optional(),
    reveal: z.enum(['each', 'all']).optional(),
    revealTime: z.string().max(5).optional(),
    /** The guest of honour's number: '' forgets it; left out keeps it */
    phone: z.string().max(24).optional()
  }),
  z.object({ do: z.literal('clue'), stop: SLUG, clue: z.string().max(400) }),
  z.object({ do: z.literal('open'), stop: z.union([SLUG, z.literal('all')]) })
])
const ORGANISER_ONLY = new Set(['ask', 'settle', 'withdraw', 'decide', 'organiser', 'plan', 'wishes', 'surprise', 'clue', 'open', 'door', 'letin', 'notnow', 'allow', 'takeout'])

const bad = (statusMessage: string) => createError({ statusCode: 400, statusMessage })
const conflict = (statusMessage: string) => createError({ statusCode: 409, statusMessage })

/**
 * The plan's wishes with an organiser's change made (#868, D377). Once a booking has taken them, held or paid,
 * a change here would never reach the host, so it's refused; so is more than the host's note holds
 */
async function newWishes(tx: Parameters<typeof linkedBooking>[0], groupId: string, change: unknown, was: GroupWish[] | null, by: string) {
  const now = changeWishes(was, change, by)
  const lines = (now ?? []).map(wishLine)
  if (lines.join('\n') === (was ?? []).map(wishLine).join('\n')) return was
  if (await linkedBooking(tx, groupId)) throw conflict('Your host has these wishes with the booking already, so they can\'t be changed here. Ask a person.')
  if (wishesText(lines).length > NOTE_MAX) throw bad('That\'s more than I can pass on in one note. Shorten a wish, or take one off.')
  return now
}

/**
 * POST /api/groups/:code/act — a member of the group, by the token in
 * `x-group-member` (#99, D160). One route for everything people do on the
 * group page, so there is one way in and one check:
 * - any member: vote (an option or `either`, while the question is open),
 *   comment on a stop or a question (up to 500 characters), take back their
 *   own comment, suggest a published product, leave;
 * - organisers also: ask about a stop (a time, a swap or keep or skip),
 *   settle or withdraw a question, add or decline a suggestion, take back
 *   anyone's comment, make another member an organiser, and replace the plan
 *   from the planner (`plan`, with the `planRev` they started from: 409 when
 *   someone changed the plan meanwhile; votes, comments and the list don't count),
 *   with a change to its wishes for the host (#868: `{ add, remove }`; left out, they stay), or the
 *   wishes alone (`wishes`), which leaves the plan and its revision as they are;
 *   surprise mode (#134, D180): turn it on or off and set it (`surprise`),
 *   a clue on a sealed stop (`clue`), open a stop early or all (`open`).
 * - who is coming (#100, D176): any member puts themselves on the list
 *   (`coming`) or adds someone by first name (`add`); the person, whoever put
 *   them on, or an organiser changes their choices (`choose`: join or skip a
 *   stop that isn't a stay), their note (`note`, members read it) or takes
 *   them off (`drop`). The group size and each stop's headcount follow on
 *   the server, so the prices do; a change that would leave a stop with
 *   nobody is 409.
 * - flights (#644, D298): any member gives, changes or takes back their own
 *   flight in or home (`flight`); only they and the organisers are shown it.
 *   Refused once the trip is booked: the cars are booked from what was given.
 * - once the trip is booked (#753, D340) nothing changes the plan: `ask`,
 *   `settle`, adding a suggestion, `plan` and `wishes` are 409; the wishes from
 *   the moment a booking has taken them, held or paid (#868).
 * - on a trip a tour organiser opened (#892, D416): `share`, whether they may
 *   have my number; adding a name or myself follows its places and last day;
 *   its last organiser hands over before leaving, and it can't be a surprise.
 * - who can join (#1130, D428), organisers only: `door` (anyone with the link,
 *   or people ask), `letin` and `notnow` on a request, `allow` to lift a no;
 *   `takeout` (#1065) takes a member out as leaving does, and keeps their
 *   number out. Never an organiser, nor someone with a share they have paid
 *   or can't be dropped from (409).
 * Every change goes through the quote engine's checks when it touches the
 * plan, bumps the group's version and answers { ok, version }. No token or a
 * left member: 401; a member asking for an organiser's move: 403.
 * 60 actions a minute per member and 240 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-act-ip:${clientIp(event)}`, 240, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  const me = await memberOf(event, g.id)
  if (!me) throw createError({ statusCode: 401, statusMessage: 'Join the plan first.' })
  const parsed = action.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw bad('I didn\'t understand that.')
  const a = parsed.data
  if (ORGANISER_ONLY.has(a.do) && me.role !== 'organiser') throw createError({ statusCode: 403, statusMessage: 'Only the organisers can do that.' })
  if (!allowRequest(`group-act:${me.id}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Slow down a little and try again.' })
  const db = getAdminDB()
  setHeader(event, 'cache-control', 'no-store')

  const question = async (id: string) => {
    const [q] = await db.select().from(groupQuestion).where(and(eq(groupQuestion.id, id), eq(groupQuestion.groupId, g.id), isNull(groupQuestion.withdrawnAt))).limit(1)
    if (!q) throw notFound()
    return q
  }
  const isOpen = (q: typeof groupQuestion.$inferSelect) => questionOpen({ settledOption: q.settledOption, withdrawn: !!q.withdrawnAt, closesAt: q.closesAt?.toISOString() ?? null })
  const done = async () => {
    await bump(db, g.id)
    const [v] = await db.select({ version: groupPlan.version }).from(groupPlan).where(eq(groupPlan.id, g.id))
    return { ok: true, version: v?.version ?? g.version + 1 }
  }

  // Booked (#753): the page lists the booking, so a change to the plan would be saved and never seen
  if ((['ask', 'settle', 'plan', 'wishes'].includes(a.do) || (a.do === 'decide' && a.add)) && await bookedDay(g.id)) throw conflict('The trip is booked, so its plan can\'t be changed here. Ask a person.')

  switch (a.do) {
    case 'vote': {
      const q = await question(a.question)
      if (!isOpen(q)) throw conflict('Voting on this has closed.')
      if (a.option !== 'either' && !q.options.some(o => o.id === a.option)) throw bad('That isn\'t one of the options.')
      await db.insert(groupVote).values({ questionId: q.id, memberId: me.id, option: a.option })
        .onConflictDoUpdate({ target: [groupVote.questionId, groupVote.memberId], set: { option: a.option, updatedAt: new Date() } })
      return await done()
    }
    case 'comment': {
      const body = a.body.replace(/\s+\n/g, '\n').trim()
      if (!body || body.length > 500) throw bad('Write up to 500 characters.')
      const [kind, ref] = a.target.split(':') as [string, string | undefined]
      if (kind === 'stop' ? !g.plan.stops.some(s => s.product === ref) && !(await bookedDay(g.id))?.lines.some(l => l.slug === ref) : kind === 'question' ? !(ref && ID.safeParse(ref).success && await question(ref)) : true) throw bad('Comment on a stop or a question in this plan.')
      if (!allowRequest(`group-comment:${me.id}`, 20, 600_000)) throw createError({ statusCode: 429, statusMessage: 'That\'s a lot of comments. Wait a few minutes.' })
      await db.insert(groupComment).values({ groupId: g.id, memberId: me.id, target: a.target, body })
      return await done()
    }
    case 'uncomment': {
      const [c] = await db.select({ id: groupComment.id, memberId: groupComment.memberId }).from(groupComment).where(and(eq(groupComment.id, a.comment), eq(groupComment.groupId, g.id), isNull(groupComment.deletedAt))).limit(1)
      if (!c) throw notFound()
      if (c.memberId !== me.id && me.role !== 'organiser') throw createError({ statusCode: 403, statusMessage: 'Only the person who wrote it, or an organiser, can take it back.' })
      await db.update(groupComment).set({ deletedAt: new Date(), body: '' }).where(eq(groupComment.id, c.id))
      return await done()
    }
    case 'suggest': {
      if (g.plan.stops.some(s => s.product === a.product)) throw conflict('That\'s already in the plan.')
      const [p] = await db.select({ slug: product.slug, name: product.name }).from(product).where(and(eq(product.slug, a.product), and(eq(product.status, 'published'), ne(product.inStay, 'only')))).limit(1)
      if (!p) throw bad('That isn\'t something I can add.')
      const open = await db.$count(groupSuggestion, and(eq(groupSuggestion.groupId, g.id), eq(groupSuggestion.status, 'open'), eq(groupSuggestion.product, p.slug)))
      if (open) throw conflict('Someone has suggested that already.')
      await db.insert(groupSuggestion).values({ groupId: g.id, memberId: me.id, product: p.slug, label: p.name.slice(0, 80) })
      return await done()
    }
    case 'share': {
      if (!g.openedAt) throw conflict('Nobody on this plan sees numbers.')
      await db.update(groupMember).set({ sharePhone: a.on }).where(eq(groupMember.id, me.id))
      return await done()
    }
    case 'leave': {
      if (g.openedAt && me.role === 'organiser') {
        const others = await db.select({ role: groupMember.role }).from(groupMember).where(and(eq(groupMember.groupId, g.id), ne(groupMember.id, me.id), isNull(groupMember.leftAt)))
        if (others.length && !others.some(o => o.role === 'organiser')) throw conflict('People have joined your trip. Make someone else an organiser first, then you can leave.')
      }
      // Someone leaving before paying their share drops out of the split: the others take it on (#101, D178)
      await dropOnLeave(g.id, me.id)
      // Never a plan with no organiser: leaveGroup hands over under a lock, and join.post makes the next joiner one
      await leaveGroup(g.id, me.id)
      return { ok: true }
    }
    case 'takeout': {
      const [m] = await db.select({ id: groupMember.id, role: groupMember.role, firstName: groupMember.firstName }).from(groupMember).where(and(eq(groupMember.id, a.member), eq(groupMember.groupId, g.id), isNull(groupMember.leftAt))).limit(1)
      if (!m) throw conflict('They have left already.')
      if (m.role === 'organiser') throw conflict(`${m.firstName} organises this plan too, so only ${m.firstName} can leave it.`)
      // Their share goes to the others, as when they leave (D178). One that was paid, or that can't be dropped, keeps them in: the page is where they pay and see it
      await dropOnLeave(g.id, m.id)
      const share = await payerFor(g.id, m.id)
      if (share && (share.payer.status === 'due' || (share.payer.sharePesewas ?? 0) > 0)) throw conflict(`${m.firstName} has a share of this trip that can't be taken off here. Ask a person.`)
      await leaveGroup(g.id, m.id, true)
      await trace({ action: 'group.taken_out', level: 'platform', facts: { group: g.id } })
      return await done()
    }
    case 'door': {
      await setJoinBy(g, a.by)
      return await done()
    }
    case 'letin': {
      await letIn(g, a.ask)
      return await done()
    }
    case 'notnow': {
      await notThisTime(g, a.ask)
      return await done()
    }
    case 'allow': {
      await allowAgain(g, a.ask)
      return await done()
    }
    case 'ask': {
      const stop = g.plan.stops.find(s => s.product === a.stop)
      if (!stop) throw bad('That stop isn\'t in the plan.')
      const already = await db.select({ id: groupQuestion.id, settledOption: groupQuestion.settledOption, withdrawnAt: groupQuestion.withdrawnAt, closesAt: groupQuestion.closesAt }).from(groupQuestion).where(and(eq(groupQuestion.groupId, g.id), eq(groupQuestion.stop, a.stop)))
      if (already.some(q => !q.settledOption && !q.withdrawnAt)) throw conflict('There\'s already a question on this stop. Settle it or take it back first.')
      const picked = a.kind === 'swap' && a.products?.length
        ? await db.select({ slug: product.slug, label: product.name }).from(product).where(and(inArray(product.slug, a.products), and(eq(product.status, 'published'), ne(product.inStay, 'only'))))
        : []
      if (a.kind === 'swap' && picked.length !== (a.products?.length ?? 0)) throw bad('Only things that are on sale can be put up against a stop.')
      const built = buildOptions(a.kind as GroupQuestionKind, stop, { times: a.times, products: picked })
      if ('error' in built) throw bad(built.error)
      let closesAt: Date | null = null
      if (a.closesAt) {
        closesAt = new Date(a.closesAt)
        if (Number.isNaN(closesAt.getTime()) || closesAt.getTime() < Date.now() + 10 * 60_000 || closesAt.getTime() > Date.parse(`${g.plan.date}T23:59:59Z`)) throw bad('Close the vote at least 10 minutes from now, and before the trip.')
      }
      // The database keeps one undecided question a stop, also when two organisers ask at once
      const [made] = await db.insert(groupQuestion).values({ groupId: g.id, stop: stop.product, kind: a.kind, options: built.options, closesAt, createdBy: me.id }).onConflictDoNothing().returning({ id: groupQuestion.id })
      if (!made) throw conflict('There\'s already a question on this stop. Settle it or take it back first.')
      return await done()
    }
    case 'settle': {
      const q = await question(a.question)
      if (q.settledOption) throw conflict('That\'s settled already.')
      const next = settlePlan(g.plan, { stop: q.stop, kind: q.kind as GroupQuestionKind, options: q.options }, a.option)
      if ('error' in next) throw conflict(next.error)
      const changed = JSON.stringify(next.plan) !== JSON.stringify(g.plan)
      const plan = changed ? await checkPlan(next.plan, g.plan.date) : g.plan
      await db.transaction(async (tx) => {
        // Keep changes nothing, so it doesn't make an organiser's open planner out of date
        if (changed) {
          // Locked first, so the list's counts read here are the ones written (D176)
          await tx.select({ id: groupPlan.id }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
          const counted = await withRoster(tx, g.id, keepPlanned(g.plan, plan), { keepSize: true })
          const [moved] = await tx.update(groupPlan).set({ plan: counted, onDate: plan.date, endsOn: endsOn(plan), planRev: sql`${groupPlan.planRev} + 1` }).where(and(eq(groupPlan.id, g.id), eq(groupPlan.planRev, g.planRev))).returning({ id: groupPlan.id })
          if (!moved) throw conflict('Someone changed the plan just now. Look again and settle it.')
        }
        await tx.update(groupQuestion).set({ settledOption: a.option, settledBy: me.id, settledAt: new Date() }).where(eq(groupQuestion.id, q.id))
        // A swap moves the stop's comments to the stop that took its place
        const into = q.kind === 'swap' ? q.options.find(o => o.id === a.option)?.product : null
        if (into && into !== q.stop) await tx.update(groupComment).set({ target: `stop:${into}` }).where(and(eq(groupComment.groupId, g.id), eq(groupComment.target, `stop:${q.stop}`)))
        // A swap or a skip changes the stop: other open questions about it go
        if (plan.stops.every(s => s.product !== q.stop)) await tx.update(groupQuestion).set({ withdrawnAt: new Date() }).where(and(eq(groupQuestion.groupId, g.id), eq(groupQuestion.stop, q.stop), isNull(groupQuestion.settledOption), isNull(groupQuestion.withdrawnAt)))
      })
      return await done()
    }
    case 'withdraw': {
      const q = await question(a.question)
      if (q.settledOption) throw conflict('That\'s settled already.')
      await db.update(groupQuestion).set({ withdrawnAt: new Date() }).where(eq(groupQuestion.id, q.id))
      return await done()
    }
    case 'decide': {
      const [s] = await db.select().from(groupSuggestion).where(and(eq(groupSuggestion.id, a.suggestion), eq(groupSuggestion.groupId, g.id), eq(groupSuggestion.status, 'open'))).limit(1)
      if (!s) throw notFound()
      if (a.add) {
        if (g.plan.stops.length >= 12) throw conflict('The plan has 12 stops, the most it can take.')
        const plan = await checkPlan({ ...g.plan, stops: [...g.plan.stops, { product: s.product, label: s.label }] }, g.plan.date)
        await db.transaction(async (tx) => {
          await tx.select({ id: groupPlan.id }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
          const counted = await withRoster(tx, g.id, keepPlanned(g.plan, plan), { keepSize: true })
          const [moved] = await tx.update(groupPlan).set({ plan: counted, planRev: sql`${groupPlan.planRev} + 1` }).where(and(eq(groupPlan.id, g.id), eq(groupPlan.planRev, g.planRev))).returning({ id: groupPlan.id })
          if (!moved) throw conflict('Someone changed the plan just now. Look again and add it.')
        })
      }
      await db.update(groupSuggestion).set({ status: a.add ? 'added' : 'declined', decidedBy: me.id }).where(eq(groupSuggestion.id, s.id))
      return await done()
    }
    case 'organiser': {
      const [m] = await db.update(groupMember).set({ role: 'organiser' }).where(and(eq(groupMember.id, a.member), eq(groupMember.groupId, g.id), isNull(groupMember.leftAt))).returning({ id: groupMember.id })
      if (!m) throw notFound()
      return await done()
    }
    case 'surprise': {
      if (a.on && g.openedAt) throw conflict('This trip has been open to join, so it can\'t be a surprise.')
      if (!a.on) {
        // Off: the guest of honour's link stops working and their number is forgotten; in the album, their invites end (D258)
        await db.transaction(async (tx) => {
          await tx.update(groupPlan).set({ surprise: null, surpriseCode: null, surprisePhoneKey: null }).where(eq(groupPlan.id, g.id))
          await endSurpriseInAlbum(tx, g.id)
        })
        return await done()
      }
      await db.transaction(async (tx) => {
        const [row] = await tx.select({ surprise: groupPlan.surprise, surpriseCode: groupPlan.surpriseCode, surprisePhoneKey: groupPlan.surprisePhoneKey }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
        const next = checkSurprise(a, row?.surprise ?? null)
        if (typeof next === 'string') throw bad(next)
        // The minutes a stop opens before it starts are kept with the surprise when it is made (#662, D276): a later change to the setting doesn't move them
        next.openBefore = row?.surprise ? row.surprise.openBefore : (await rulesNow(GROUP_RULES)).surpriseOpenBeforeMinutes
        if (next.openBefore == null) delete next.openBefore
        let key = row?.surprisePhoneKey ?? null
        if (a.phone !== undefined) {
          if (a.phone.trim() === '') key = null
          else {
            const phone = groupPhone(a.phone)
            if (!phone) throw bad('Give their number like 024 555 0199, or leave it empty.')
            // Their number already in the plan means they can already see it
            const [inPlan] = await tx.select({ id: groupMember.id }).from(groupMember).where(and(eq(groupMember.groupId, g.id), eq(groupMember.phone, phone), isNull(groupMember.leftAt))).limit(1)
            if (inPlan) throw conflict('That number is already in this plan, so they can see it. Ask them to leave it first.')
            key = phoneKey(phone)
            // They asked to join before it was their surprise (#1130): the request goes, so nobody lets them in
            await tx.delete(groupAsk).where(and(eq(groupAsk.groupId, g.id), eq(groupAsk.phoneKey, key), eq(groupAsk.state, 'waiting')))
          }
        }
        await tx.update(groupPlan).set({ surprise: next, surpriseCode: row?.surpriseCode ?? newGroupCode(), surprisePhoneKey: key }).where(eq(groupPlan.id, g.id))
      })
      return await done()
    }
    case 'clue':
    case 'open': {
      // Booked: a stop the weather swapped in is one of the day's too (#753)
      const booked = (await bookedDay(g.id))?.lines.map(l => l.slug) ?? []
      await db.transaction(async (tx) => {
        const [row] = await tx.select({ surprise: groupPlan.surprise, plan: groupPlan.plan }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
        if (!row?.surprise) throw conflict('This plan isn\'t a surprise.')
        if (a.stop !== 'all' && !row.plan.stops.some(x => x.product === a.stop) && !booked.includes(a.stop)) throw bad('That stop isn\'t in the plan.')
        let next = row.surprise
        if (a.do === 'clue') {
          if (a.stop === 'all') throw bad('A clue is for one stop.')
          const clues = setClue(row.surprise.clues, a.stop, a.clue)
          if (typeof clues === 'string') throw bad(clues)
          next = { ...row.surprise, clues }
        }
        else if (!row.surprise.opened.includes(a.stop)) next = { ...row.surprise, opened: [...row.surprise.opened, a.stop] }
        await tx.update(groupPlan).set({ surprise: next }).where(eq(groupPlan.id, g.id))
      })
      return await done()
    }
    case 'plan': {
      if (a.version !== g.planRev) throw conflict('Someone changed the group\'s plan while you were working on it. Open it again to see their changes.')
      if ((a.plan as { theme?: unknown } | null)?.theme !== g.themeSlug) throw bad('A group plan keeps its occasion.')
      const plan = await checkPlan(a.plan, g.plan.date)
      await db.transaction(async (tx) => {
        // The list decides the headcounts once people are on it (D176): the planner's are replaced by theirs
        const [row] = await tx.select({ wishes: groupPlan.wishes, openNow: groupPlan.openNow, openUntil: groupPlan.openUntil }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
        const counted = await withRoster(tx, g.id, plan)
        // A trip open to join (#892): its places are the group's size, and its last day keeps its distance when the day moves
        const open = { ...(row?.openNow ? { openPlaces: counted.guests } : {}), ...(row?.openUntil && plan.date !== g.onDate ? { openUntil: movedUntil(row.openUntil, g.onDate, plan.date, new Date().toISOString().slice(0, 10)) } : {}) }
        const [moved] = await tx.update(groupPlan).set({ ...(a.wishes === undefined ? {} : { wishes: await newWishes(tx, g.id, a.wishes, row?.wishes ?? null, me.id) }), ...open, plan: counted, onDate: plan.date, endsOn: endsOn(plan), planRev: sql`${groupPlan.planRev} + 1` }).where(and(eq(groupPlan.id, g.id), eq(groupPlan.planRev, g.planRev))).returning({ id: groupPlan.id })
        if (!moved) throw conflict('Someone changed the group\'s plan while you were working on it. Open it again to see their changes.')
        // Questions about stops that are no longer in the plan are withdrawn
        const gone = g.plan.stops.map(s => s.product).filter(p => !plan.stops.some(s => s.product === p))
        if (gone.length) await tx.update(groupQuestion).set({ withdrawnAt: new Date() }).where(and(eq(groupQuestion.groupId, g.id), inArray(groupQuestion.stop, gone), isNull(groupQuestion.settledOption), isNull(groupQuestion.withdrawnAt)))
      })
      return await done()
    }
    case 'wishes': {
      await db.transaction(async (tx) => {
        const [row] = await tx.select({ wishes: groupPlan.wishes }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
        await tx.update(groupPlan).set({ wishes: await newWishes(tx, g.id, a.wishes, row?.wishes ?? null, me.id) }).where(eq(groupPlan.id, g.id))
      })
      return await done()
    }
    case 'flight': {
      let next: MemberFlight | null = null
      if (a.flight) {
        const { maxBags } = await rulesNow(PICKUP_RULES)
        const f = cleanArrival({ ...a.flight, day: 0 }, { guests: g.plan.guests, nights: 0, maxBags })
        if (!f) throw bad(`Say how many of the group are on it, 1 to ${g.plan.guests}.`)
        const gap = arrivalMissing({ ...f, ...(a.way === 'out' ? { out: true as const } : {}) })
        if (gap) throw bad(`${gap}.`)
        if (a.flight.bags > maxBags) throw bad(`At most ${maxBags} big bags on one flight.`)
        if (flightDay(g.plan, a.way, a.flight.date) == null) throw bad(a.way === 'in' ? 'Pick one of the trip\'s days for your flight in.' : 'Pick one of the trip\'s days, or the morning after, for your flight home.')
        next = { flight: f.flight, at: f.at, date: a.flight.date, people: f.people, childSeats: f.childSeats, bags: f.bags }
      }
      await db.transaction(async (tx) => {
        // Under the plan's lock: a booking made meanwhile has its cars already
        await tx.select({ id: groupPlan.id }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
        if (await linkedBooking(tx, g.id)) throw conflict('The trip is booked, cars included. Tell an organiser about your flight, so they can tell the host.')
        const [row] = await tx.select({ flights: groupMember.flights }).from(groupMember).where(and(eq(groupMember.id, me.id), isNull(groupMember.leftAt)))
        if (!row) throw notFound()
        const { [a.way]: _was, ...rest } = row.flights ?? {}
        const flights = next ? { ...rest, [a.way]: next } : rest
        await tx.update(groupMember).set({ flights: Object.keys(flights).length ? flights : null }).where(eq(groupMember.id, me.id))
      })
      return await done()
    }
    case 'coming': {
      const open = await mayAdd(g, me)
      await changeRoster(g.id, async (tx, people) => {
        if (people.some(p => p.memberId === me.id)) throw conflict('You\'re on the list already.')
        await open?.(tx, people.filter(p => p.addedBy === me.id).length)
        const { rosterMax } = await rulesNow(GROUP_RULES)
        if (people.length >= rosterMax) throw conflict(`The list is full: a plan can name ${rosterMax} people.`)
        // The database keeps one place a member (group_traveller_one_per_member), also for two taps at once
        const [made] = await tx.insert(groupTraveller).values({ groupId: g.id, memberId: me.id, addedBy: me.id, firstName: me.firstName }).onConflictDoNothing().returning({ id: groupTraveller.id })
        if (!made) throw conflict('You\'re on the list already.')
      })
      return await done()
    }
    case 'add': {
      const firstName = cleanFirstName(a.firstName)
      if (!firstName) throw bad('Give their first name (up to 30 letters).')
      const open = await mayAdd(g, me)
      await changeRoster(g.id, async (tx, people) => {
        await open?.(tx, people.filter(p => p.addedBy === me.id || p.memberId === me.id).length)
        const { rosterMax } = await rulesNow(GROUP_RULES)
        if (people.length >= rosterMax) throw conflict(`The list is full: a plan can name ${rosterMax} people.`)
        if (people.filter(p => p.addedBy === me.id && p.memberId !== me.id).length >= 20) throw conflict('You\'ve added 20 people. Ask them to join the plan themselves.')
        await tx.insert(groupTraveller).values({ groupId: g.id, addedBy: me.id, firstName })
      })
      return await done()
    }
    case 'drop':
    case 'choose':
    case 'note': {
      if (a.do === 'note') {
        const note = cleanNote(a.note)
        if (note === false) throw bad('Keep the note to 200 characters, with no links or phone numbers.')
      }
      if (a.do === 'choose') {
        if (!g.plan.stops.some(s => s.product === a.stop)) throw bad('That stop isn\'t in the plan.')
        if ((await staysAmong(db, [a.stop])).size) throw bad('The whole group shares where it stays.')
      }
      await changeRoster(g.id, async (tx, people) => {
        const t = people.find(p => p.id === a.person)
        if (!t) throw notFound()
        if (!mayEdit(t, me)) throw createError({ statusCode: 403, statusMessage: 'Only they, whoever put them on the list, or an organiser can change that.' })
        if (a.do === 'drop') {
          // Forgotten at once, like a member who leaves (D160, D176)
          await tx.update(groupTraveller).set({ removedAt: new Date(), firstName: 'Guest', note: null, skips: [] }).where(eq(groupTraveller.id, t.id))
        }
        else if (a.do === 'choose') {
          const skips = a.join ? t.skips.filter(x => x !== a.stop) : [...new Set([...t.skips, a.stop])]
          await tx.update(groupTraveller).set({ skips }).where(eq(groupTraveller.id, t.id))
        }
        else {
          await tx.update(groupTraveller).set({ note: cleanNote(a.note) || null }).where(eq(groupTraveller.id, t.id))
        }
      }, { keepPlaceIfStuck: a.do === 'drop' })
      return await done()
    }
  }
})
