/**
 * What the sales desk is asked, word for word (#1096, D471, D472): the
 * question, what it is given to read, and its tools for each kind of work. No
 * database, so the desk's test set (`tests/ai/sets/salesWork.ts`) asks exactly
 * what the site asks.
 *
 * Reading and writing are two calls. The one that reads pages has no tool at
 * all; what it kept goes to the one that writes as someone else's words
 * (`outside`, D437), and that one has no tool either. Nor does the one that
 * writes a quote: it says [price], and the app puts the engine's figures in.
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import type { DeskPromptId } from '../../../concierge/server/prompts/index'
import type { OutsideContent } from '../../../concierge/server/utils/deskCall'
import type { LeadKind } from '../../shared/utils/pipeline'
import { cardWords, maskedWords, pageForModel, type CardFact, type SalesPage } from '../../shared/utils/salesDesk'

export type SalesPrompt = Extract<DeskPromptId, 'sales.read' | 'sales.write' | 'sales.quote'>
export const isSalesWork = (p: string): p is SalesPrompt => ['sales.read', 'sales.write', 'sales.quote'].includes(p)
/** No call of the desk's work has a tool: whatever a page says, there is nothing to act with */
export const SALES_TOOLS: [] = []

export interface SalesAsk { prompt: SalesPrompt, question: string, outside: OutsideContent[] }
export interface AskedLead { kind: LeadKind, name: string, contactName: string | null }

const A: Record<LeadKind, string> = { company: 'a company', institution: 'an institution (a school, church, club or public body)', organiser: 'someone who organises trips for a group', sponsor: 'a company that may sponsor a treasure hunt or an event' }
/** A business by its name; an organiser is a person, so theirs is never sent (D239) */
export const whoFor = (l: AskedLead) => l.kind === 'organiser' ? `${A.organiser}. Write [organiser] where their group's name goes` : `${l.name}, ${A[l.kind]}`
const clean = (s: string) => scrubContact(s).text

export function readAsk(l: AskedLead, pages: SalesPage[]): SalesAsk {
  return {
    prompt: 'sales.read',
    question: clean(`Write the research card for ${l.kind === 'organiser' ? A.organiser : whoFor(l)}. ${pages.length === 1 ? 'There is one page, page 1.' : `There are ${pages.length} pages, 1 to ${pages.length}, in that order.`}`),
    outside: pages.map((p, i) => ({ what: `page ${i + 1}`, text: pageForModel(p.text, l) }))
  }
}

const card = (facts: CardFact[]): OutsideContent[] => facts.length ? [{ what: 'the research card, from their public pages', text: cardWords(facts) }] : []
const NO_CARD = 'You know nothing about them beyond this.'

export function approachAsk(l: AskedLead, facts: CardFact[], maxWords: number): SalesAsk {
  return {
    prompt: 'sales.write',
    question: clean([
      `Write the three messages of a first contact with ${whoFor(l)}. We have never spoken.`,
      facts.length ? 'Use the research card.' : NO_CARD,
      'MESSAGE 1 opens: who we are in a few words, why it might suit them now, and one easy question. MESSAGE 2 is for about a week later with no answer: a new idea, not a reminder. MESSAGE 3 is the last: it closes politely and leaves the door open.',
      `Each is at most ${Math.min(maxWords, 100)} words.`
    ].join(' ')),
    outside: card(facts)
  }
}

export interface FollowUpAbout { stage: string, nextStep: string | null, nextOn: string | null, /** The last message sent, as it was approved */ last: string | null }
export function followUpAsk(l: AskedLead, facts: CardFact[], f: FollowUpAbout, maxWords: number): SalesAsk {
  return {
    prompt: 'sales.write',
    question: clean([
      `Write one follow-up, MESSAGE 1, to ${whoFor(l)}. We have been in touch; they are at the stage "${f.stage}".`,
      f.nextStep ? `Our next step was "${maskedWords(f.nextStep, l)}"${f.nextOn ? `, due on ${f.nextOn}` : ''}. Write the message that does it.` : 'We set no next step. Ask one easy question that moves it on.',
      facts.length || f.last ? 'What we have on them is above.' : NO_CARD,
      `At most ${Math.min(maxWords, 100)} words.`
    ].join(' ')),
    outside: [...card(facts), ...(f.last ? [{ what: 'the last message we sent them', text: f.last }] : [])]
  }
}

export interface QuoteAbout { occasion: string, date: string, guests: number, nights: number | null, stops: Array<{ product: string, name: string }> }
export function quoteAsk(l: AskedLead, facts: CardFact[], q: QuoteAbout, maxWords: number): SalesAsk {
  return {
    prompt: 'sales.quote',
    question: clean([
      `Write the message that gives ${whoFor(l)} their price. They asked for: ${q.occasion.replace(/-/g, ' ')}, ${q.date}, ${q.guests} people${q.nights ? `, ${q.nights} ${q.nights === 1 ? 'night' : 'nights'}` : ''}.`,
      `In it: ${q.stops.map(s => s.name).join(', ')}.`,
      `At most ${maxWords} words.`
    ].join(' ')),
    outside: card(facts)
  }
}
/** Said once when what it wrote can't be kept */
export const againWords = (problem: string) => `That can't be used. ${problem} Write it all again, following every rule, in the same form.`
