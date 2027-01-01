import { and, desc, eq, ne } from 'drizzle-orm'
import { approval, corporateAccount, organization, ruleRun } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { instantIsPaused, instantProducts, pauseInstant, resumeInstant } from '../../../catalogue/server/utils/instantPause'
import { creditOf, setCreditTerms } from '../../../booking/server/utils/credit'
import { callAbout, callReady, chaseNow, chaseReady, stopCalling, stopName, tellHost, tellHostReady } from '../../../tripdays/server/utils/chasers'
import { callAboutIncident, incidentCallReady, incidentName, stopCallingAboutIncident } from '../../../tripdays/server/utils/incidentCalls'
import { adsName, pauseAds, pauseAdsReady, resumeAds } from '../utils/channelCost'
import { comeBackFirstWaits, comeBackReady, queueComeBacks, stopComeBacks } from '../../../messaging/server/utils/comeBackSend'
import { mustBeApproved } from './gate'
import type { ActionKey, Door, Playbook } from './registry'

/**
 * What a playbook may do (#1089, D449): this list and nothing else. Each looks
 * at what it is about on the server, both when the task is written and again
 * as it acts, and acts through the other layers' own functions.
 *
 * - `door` is the one-way door it is behind (D88), if any. One with a door is
 *   only ever level 3 (`runLevel()`), and `perform()` refuses it without an
 *   approval, whoever calls.
 * - `act` may be called again after a stop half way: the second time finds the
 *   work done and says so.
 * - What is done already, by another task, is no reason to say nothing: this one
 *   holds it too, or undoing the other would lift it in the middle of a breach.
 * - `undo` puts back what stood before. Anything changed since by a person is
 *   left as they made it, and said.
 */
export type Run = typeof ruleRun.$inferSelect
export interface Ready { title: string, /** What acting on it does */ will: string, /** What it stands on that its words may leave out: sealed with them (#1090) */ stands?: unknown, /** Why there is nothing to do */ nothing?: string, /** Only a person can do it now: a task at level 1, whatever the rule's level (#1097) */ byHand?: boolean }
export interface Action {
  label: string
  door: Door | null
  /**
   * Whether its first time is still to come (#1099, D510): until then it is at level 3, and `perform()` refuses it without a yes,
   * whatever the rule's level. `runId`: not when that run is being done under one
   */
  firstWaits?: (playbook: string, runId?: string) => Promise<boolean>
  /** Doing it, or a no, is the end of it: whatever its measure still counts is about somebody new, and a run of its own (#1099) */
  overOnceAnswered?: true
  /** It lasts as long as the breach: a flag comes down by itself */
  endsWithBreach?: boolean
  ready: (subject: string, p: Playbook, name: string) => Promise<Ready>
  /** What came of it, in words. `by`: the person, or null when the app does it by itself */
  act: (run: Run, by: string | null) => Promise<string>
  undo: (run: Run, by: string) => Promise<string>
}

export const idIn = (subject: string, kind: 'partner' | 'company' | 'stop' | 'incident' | 'campaign'): string => {
  const [is, id] = subject.split(':')
  if (is !== kind || !id) throw createError({ statusCode: 409, statusMessage: `This task isn't about a ${kind}.` })
  return id
}
/** What a task is about, as we know it now: a business, or a stop by its booking's code; '' for the platform's own */
export async function nameOf(subject: string): Promise<string> {
  const [kind, id] = subject.split(':')
  if (!id) return ''
  if (kind === 'stop') return stopName(id)
  if (kind === 'incident') return incidentName(id)
  if (kind === 'campaign') return adsName(id)
  const db = getAdminDB()
  const [r] = kind === 'partner'
    ? await db.select({ name: organization.name }).from(organization).where(eq(organization.id, id)).limit(1)
    : await db.select({ name: corporateAccount.name }).from(corporateAccount).where(eq(corporateAccount.id, id)).limit(1)
  if (!r) throw createError({ statusCode: 404, statusMessage: 'The business this is about isn\'t here any more.' })
  return r.name
}
/** Another task whose doing still stands for the same business. What it holds isn't this one's to put back */
async function alsoHeldBy(run: Run): Promise<Run | null> {
  const [r] = await getAdminDB().select().from(ruleRun).where(and(eq(ruleRun.organizationId, run.organizationId), eq(ruleRun.action, run.action), eq(ruleRun.subject, run.subject), eq(ruleRun.status, 'done'), ne(ruleRun.id, run.id))).orderBy(desc(ruleRun.doneAt)).limit(1)
  return r ?? null
}
const blockedByATask = async (subject: string) => await getAdminDB().$count(ruleRun, and(eq(ruleRun.action, 'block_credit'), eq(ruleRun.subject, subject), eq(ruleRun.status, 'done'))) > 0
const dayOf = (r: Run) => (r.doneAt ?? r.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const list = (names: string[]) => names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''
const companyHost = async (id: string) => (await getAdminDB().select({ org: corporateAccount.organizationId }).from(corporateAccount).where(eq(corporateAccount.id, id)).limit(1))[0]?.org
const cedis = (pesewas: number) => `GH₵${(pesewas / 100).toLocaleString('en-GB')}`

export const ACTIONS: Record<ActionKey, Action> = {
  pause_instant_booking: {
    label: 'Pause a partner\'s instant booking',
    door: null,
    async ready(subject, _p, name) {
      const id = idIn(subject, 'partner')
      const title = `Pause ${name}'s instant booking`
      // Paused for another rule, or an earlier breach: this one can hold it too, so undoing the other doesn't lift it
      if (await instantIsPaused(id)) return { title: `Keep ${name}'s instant booking paused`, will: 'It is paused already, from an earlier task. This keeps it paused when that one is undone.' }
      const stops = await instantProducts(id)
      if (!stops.length) return { title, will: '', nothing: 'None of its stops is booked at once: each asks the partner first.' }
      const onSite = stops.filter(s => s.inStay !== 'only').map(s => s.name)
      const inFlats = stops.filter(s => s.inStay !== 'no').map(s => s.name)
      return { title, stands: stops.map(s => s.id).sort(), will: [onSite.length ? `${list(onSite)} ${onSite.length === 1 ? 'is' : 'are'} sold on request: the partner says yes to each before it is confirmed.` : '', inFlats.length ? `${list(inFlats)} ${inFlats.length === 1 ? 'comes' : 'come'} off the menu in the flats.` : '', 'Bookings and orders already made stay as they are.'].filter(Boolean).join(' ') }
    },
    async act(run) {
      return await pauseInstant(idIn(run.subject, 'partner')) ? 'Paused. New bookings ask the partner first.' : 'It was paused already.'
    },
    async undo(run) {
      const other = await alsoHeldBy(run)
      if (other) return `Still paused: ${other.ruleId} holds it too, since ${dayOf(other)}. Undo that one as well to book at once again.`
      return await resumeInstant(idIn(run.subject, 'partner')) ? 'Its stops are booked the way they were before.' : 'It wasn\'t paused any more, so nothing changed.'
    }
  },
  block_credit: {
    label: 'Take a company\'s credit terms off',
    door: null,
    async ready(subject, _p, name) {
      const title = `Stop new bookings on credit for ${name}`
      const now = await creditOf(idIn(subject, 'company'))
      if (!now) {
        return await blockedByATask(subject)
          ? { title: `Keep ${name} off credit`, will: 'Its credit terms are off already, from an earlier task. This keeps them off when that one is undone.' }
          : { title, will: '', nothing: 'It has no credit terms, so nothing new can go on credit.' }
      }
      return { title, will: `Its credit terms (${now.days} days, up to ${cedis(now.limitPesewas)}) come off, so a new booking is paid like anyone's. Bookings already on credit keep their terms, and what it owes stays owed.` }
    },
    async act(run, by) {
      const id = idIn(run.subject, 'company')
      const [host, now] = [await companyHost(id), await creditOf(id)]
      if (!host || !now) return run.before ? 'Its credit terms are off.' : 'It had no credit terms already.'
      // Kept before they come off, so a stop between the two can't lose them
      await getAdminDB().update(ruleRun).set({ before: { days: now.days, limitPesewas: now.limitPesewas } }).where(eq(ruleRun.id, run.id))
      // Nobody signed in: the event log says which job did it
      await setCreditTerms(host, id, null, by ?? '')
      return 'Its credit terms are off. New bookings are paid like anyone\'s.'
    },
    async undo(run, by) {
      const id = idIn(run.subject, 'company')
      const was = run.before as { days: number, limitPesewas: number } | null
      const other = await alsoHeldBy(run)
      if (other) {
        // Two may hold it: the one that stays keeps what to put back, unless it took newer terms off itself
        if (was && !other.before) await getAdminDB().update(ruleRun).set({ before: run.before }).where(eq(ruleRun.id, other.id))
        return `Still off credit: ${other.ruleId} holds it too, since ${dayOf(other)}. Undo that one as well to put its terms back.`
      }
      const [host, now] = [await companyHost(id), await creditOf(id)]
      if (!host || !was) return 'It had no credit terms before, so nothing changed.'
      if (now) return 'Somebody has given it credit terms since. They are left as they are.'
      try { await setCreditTerms(host, id, { days: was.days, limitPesewas: was.limitPesewas }, by) }
      catch (e) {
        // System → Bookings may allow less than it had by now (#663): said, and left for a person to choose
        const x = e as { statusCode?: number, message?: string }
        if (!x.statusCode || x.statusCode >= 500) throw e
        throw createError({ statusCode: 409, statusMessage: `It had ${was.days} days, up to ${cedis(was.limitPesewas)}, and that can't be given back now: ${String(x.message).replace(/\.?$/, '.')} Give it new terms on its own page.` })
      }
      return `Its credit terms are back: ${was.days} days, up to ${cedis(was.limitPesewas)}.`
    }
  },
  raise_flag: {
    label: 'Put up a banner',
    door: null,
    endsWithBreach: true,
    async ready(_subject, p) {
      return { title: `Put up: ${p.flag!.title}`, will: `Every System page says so at the top until the number is back inside its limit: “${p.flag!.says}” It stops nothing by itself.` }
    },
    // The run is the flag: while it is done and its breach goes on, it is up (`flagsUp()`)
    async act() { return 'The banner is up.' },
    async undo() { return 'The banner is down.' }
  },
  // Trip days (#1112, D474). Each writes only to who is on that stop already, or to 82Brands' own people on duty; who, the trip days' own functions decide
  chase_partner: {
    label: 'Ask a partner again',
    door: null,
    async ready(subject, _p, name) {
      return { title: `Ask again: ${name}`, ...await chaseReady(idIn(subject, 'stop'), 'partner') }
    },
    act: run => chaseNow(idIn(run.subject, 'stop'), 'partner', run.id),
    async undo() { return NO_MORE }
  },
  chase_driver: {
    label: 'Get a driver\'s details to the guest',
    door: null,
    async ready(subject, _p, name) {
      return { title: `Driver for ${name}`, ...await chaseReady(idIn(subject, 'stop'), 'driver') }
    },
    act: run => chaseNow(idIn(run.subject, 'stop'), 'driver', run.id),
    async undo() { return NO_MORE }
  },
  tell_host_car: {
    label: 'Tell a host its ride has no car',
    door: null,
    async ready(subject, _p, name) {
      return { title: `Tell the host: no car for ${name}`, ...await tellHostReady(idIn(subject, 'stop')) }
    },
    act: run => tellHost(idIn(run.subject, 'stop'), run.id),
    async undo() { return NO_MORE }
  },
  call_duty_partner: {
    label: 'Call whoever is on duty about a partner',
    door: null,
    async ready(subject, _p, name) {
      return { title: `Call whoever is on duty: ${name}`, ...await callReady(idIn(subject, 'stop'), 'partner') }
    },
    act: run => callAbout(idIn(run.subject, 'stop'), 'partner', run.id),
    async undo(run) { return await stopCalling(idIn(run.subject, 'stop'), 'partner') ? 'Nobody else is called about it.' : 'Nobody was being called any more.' }
  },
  call_duty_driver: {
    label: 'Call whoever is on duty about a driver',
    door: null,
    async ready(subject, _p, name) {
      return { title: `Call whoever is on duty: driver for ${name}`, ...await callReady(idIn(subject, 'stop'), 'driver') }
    },
    act: run => callAbout(idIn(run.subject, 'stop'), 'driver', run.id),
    async undo(run) { return await stopCalling(idIn(run.subject, 'stop'), 'driver') ? 'Nobody else is called about it.' : 'Nobody was being called any more.' }
  },
  // #1113: 82Brands' own people again, about an incident nobody has taken
  call_duty_incident: {
    label: 'Call whoever is on duty about an incident',
    door: null,
    async ready(subject, _p, name) {
      return { title: `Call whoever is on duty: ${name}`, ...await incidentCallReady(idIn(subject, 'incident')) }
    },
    act: run => callAboutIncident(idIn(run.subject, 'incident'), run.id),
    async undo(run) { return await stopCallingAboutIncident(idIn(run.subject, 'incident')) ? 'Nobody else is called about it.' : 'Nobody was being called any more.' }
  },
  // #1097: at Meta, only the ad set named for that campaign, in our own ad account. Its undo spends again, so it is a person's, with two-step sign-in
  pause_ad_set: {
    label: 'Pause a campaign\'s ad set',
    door: null,
    async ready(subject, _p, name) {
      return { title: `Pause ads: ${name}`, ...await pauseAdsReady(idIn(subject, 'campaign')) }
    },
    act: (run, by) => pauseAds(idIn(run.subject, 'campaign'), { by, will: run.will, before: run.before }, was => getAdminDB().update(ruleRun).set({ before: was }).where(eq(ruleRun.id, run.id))),
    async undo(run) {
      const other = await alsoHeldBy(run)
      // One done by hand holds nothing at Meta
      if (run.before && other?.before) return `Still paused: another task holds it too, since ${dayOf(other)}. Undo that one as well to turn it back on.`
      return resumeAds(idIn(run.subject, 'campaign'), run.before)
    }
  },
  // #1099: guests who agreed to offers, once a year each. Who, the messaging layer decides, and looks again as each goes
  send_come_back: {
    label: 'Write to guests who agreed to offers',
    door: null,
    firstWaits: comeBackFirstWaits,
    overOnceAnswered: true,
    ready: (_subject, p) => comeBackReady(p.id),
    act: run => queueComeBacks(run.playbook, run.id),
    undo: run => stopComeBacks(run.id)
  }
}
const NO_MORE = 'Nothing more is sent about it. What was sent stays sent.'

/** The approval this run is being done under: claimed by a yes, for this run and no other */
async function claimedFor(runId: string, approvalId: string | null): Promise<string | null> {
  if (!approvalId) return null
  const [a] = await getAdminDB().select({ id: approval.id }).from(approval).where(and(eq(approval.id, approvalId), eq(approval.runId, runId), eq(approval.status, 'doing'))).limit(1)
  return a?.id ?? null
}

/**
 * The only way an action is done. One behind a door needs the approval it is
 * done under, so no level, switch or caller can reach it otherwise (D88)
 */
export async function perform(run: Run, by: string | null, approvalId: string | null = null): Promise<string> {
  const a = ACTIONS[run.action as ActionKey]
  if (!a) throw createError({ statusCode: 409, statusMessage: 'The app can\'t do this any more.' })
  if (await a.firstWaits?.(run.playbook, run.id)) mustBeApproved('new_contact', null)
  mustBeApproved(a.door, a.door ? await claimedFor(run.id, approvalId) : null)
  return a.act(run, by)
}

/** The only way one is undone. What is behind a door can't be: there is nothing to put back */
export async function putBack(run: Run, by: string): Promise<string> {
  const a = ACTIONS[run.action as ActionKey]
  if (!a || a.door) throw createError({ statusCode: 409, statusMessage: 'This can\'t be undone.' })
  return a.undo(run, by)
}
