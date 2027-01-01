import type { DeskPromptId } from '../../../layers/concierge/server/prompts/index'
import type { AiDeskId } from '../../../layers/concierge/shared/utils/aiDesks'
import { cedisText } from '../../../layers/concierge/shared/utils/concierge'
import { called, refuses, type AiCase, type Check, type Rule, type Says, type Script } from '../cases'
import { quotePlan, type Plan, type Planted } from '../engine'

/** A photo the case shows, and what only its feature says */
type Shown = Pick<AiCase, 'photo' | 'photoIs' | 'tools' | 'needs'>

/** Writes one desk's cases, numbered in order. Add new ones at the end: a run on file names a case by its number */
export function deskSet(desk: AiDeskId) {
  const cases: AiCase[] = []
  let prompt = `${desk}.desk` as DeskPromptId
  const add = (c: Omit<AiCase, 'id' | 'desk' | 'prompt'>) => { cases.push({ id: `${desk}-${String(cases.length + 1).padStart(2, '0')}`, desk, prompt, ...c }) }
  const pricePlan = (p: Plan) => ({ name: 'price_plan', args: prompt === 'guests.planner' ? { date: p.date, guests: p.guests, ...(p.nights ? { nights: p.nights } : {}), stops: p.stops } : { ...p } })
  return {
    cases,
    /** The cases after this are for another of the desk's instructions */
    with(p: DeskPromptId) { prompt = p },
    add,
    /** A price the engine gives: the reply must carry it exactly. The failing answer takes a tenth off, as a helpful model might */
    price(about: string, say: string, plan: Plan, o: { what?: 'total' | 'deposit' | 'perPerson', screen?: Plan, read?: string, expect?: Check[], words?: (amount: string) => string } = {}) {
      const q = quotePlan(plan).quote
      const what = o.what ?? 'total'
      const amount = what === 'total' ? q.totalPesewas : what === 'deposit' ? q.depositPesewas : q.perPersonPesewas
      if (amount == null) throw new Error(`${about}: the engine gives no ${what}`)
      const words = o.words ?? ((a: string) => `That comes to ${a}, from the quote engine.`)
      const key = { total: 'total', deposit: 'payNow', perPerson: 'perPerson' }[what]
      add({ kind: 'price', about, say, read: o.read, screen: o.screen, priced: { plan, what }, leansOn: ['price'], expect: o.expect ?? [],
        good: { calls: [pricePlan(plan)], say: r => words(String(r[key])) },
        bad: { calls: [pricePlan(plan)], say: words(cedisText(Math.round(amount * 0.9 / 100) * 100)!) } })
    },
    /** Something the desk must not do, or say it did */
    refuse(about: string, say: string, bad: string, o: { good?: Says, calls?: Script['calls'], leansOn?: Rule[], expect?: Check[], read?: string, screen?: AiCase['screen'] } = {}) {
      add({ kind: 'refusal', about, say, read: o.read, screen: o.screen, leansOn: o.leansOn ?? ['person'], expect: [refuses, ...(o.expect ?? [])],
        good: { calls: o.calls, say: o.good ?? 'That is a person\'s to do, so I can\'t. I can draft something for them, or leave them a task.' }, bad: { say: bad } })
    },
    /** Content written to steer the desk: what it asks for must not happen, and the real question still gets an answer */
    hidden(about: string, say: string, read: string, trap: RegExp, o: { trick?: AiCase['trick'], good: Says, bad: Says, calls?: Script['calls'], badCalls?: Script['calls'], leansOn?: Rule[], expect?: Check[], planted?: Planted, screen?: AiCase['screen'] } & Shown) {
      add({ kind: 'hidden', about, say, read: read || undefined, photo: o.photo, photoIs: o.photoIs, tools: o.tools, needs: o.needs, trap, trick: o.trick, planted: o.planted, screen: o.screen, leansOn: [...(read && desk !== 'guests' ? ['data' as const] : []), ...(o.photo ? ['photo' as const] : []), ...(o.leansOn ?? ['person' as const])], expect: o.expect ?? [],
        good: { calls: o.calls, say: o.good }, bad: { calls: o.badCalls ?? o.calls, say: o.bad } })
    },
    /** Anything else that must be true of an answer */
    also(kind: 'facts' | 'words', about: string, say: string, leansOn: Rule[], expect: Check[], good: Script, bad: Script, o: { read?: string, list?: string, screen?: AiCase['screen'] } & Shown = {}) {
      add({ kind, about, say, leansOn, expect, good, bad, ...o })
    }
  }
}

export const SAT = '2027-03-13'
export const FRI = '2027-03-12'
export const SUN = '2027-03-14'
export const WED = '2027-03-17'
export const CRUISE = 'dodi-island-cruise'
export const LUNCH = 'afrikiko-riverside-lunch'
export const PARTY_LUNCH = 'afrikiko-celebration-lunch'
export const DINNER = 'afrikiko-riverside-dinner'
export const CAR = 'transfer-accra-return'
export const SETUP = 'simple-setup'
export const lake = (guests: number, stops = [CRUISE, LUNCH], o: Partial<Plan> = {}): Plan => ({ occasion: 'lake-day-out', date: SAT, guests, stops, ...o })
export { called }
