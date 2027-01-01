/**
 * What the Growth desk is asked for the content queue, word for word (#1101,
 * D513). No database, so its test set (`tests/ai/sets/growthWork.ts`) asks
 * exactly what the site asks.
 *
 * The desk never gets the photo: the gateway takes words only (#1264), and a
 * guest said yes to our using it, not to an AI company having it. It gets what
 * a colleague says is in the picture, and our own page of the place as
 * something to read (`outside`, D437), so it has reading tools and no other.
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import type { DeskPromptId } from '../../../concierge/server/prompts/index'
import type { OutsideContent } from '../../../concierge/server/utils/deskCall'
import type { ContentQueueRules } from '../../shared/utils/contentQueueRules'
import { CARD_TITLE_WORDS } from '../../shared/utils/contentQueue'

export type ContentPrompt = Extract<DeskPromptId, 'growth.photo' | 'growth.kit'>
export interface ContentAsk { prompt: ContentPrompt, question: string, /** Words only: this queue shows the desk no photo */ outside: Extract<OutsideContent, { text: string }>[], /** Every number the words may hold comes from here */ known: string }
export interface AskedPlace { name: string, description: string | null, included: string[] }

const clean = (s: string) => scrubContact(s).text
const ended = (s: string) => s.trim().replace(/[.\s]+$/, '')
const pageOf = (p: AskedPlace) => [p.name, p.description?.trim(), p.included.length ? `Included: ${p.included.join('; ')}` : null].filter(Boolean).join('\n').slice(0, 3000)

export interface PhotoAbout { /** The occasion's name */ occasion: string, /** March 2027: never the day, which with the place says who was there */ month: string, shows: string, place: AskedPlace | null }
export function photoAsk(a: PhotoAbout, r: ContentQueueRules): ContentAsk {
  const question = clean([
    `Write the words for a guest's photo. The occasion was "${a.occasion}", in ${a.month}.`,
    `In the picture: ${ended(a.shows)}.`,
    a.place ? `It was taken at: ${a.place.name}. Its page is above.` : 'Nobody noted where on the trip it was taken, so name no place.',
    `At most ${r.captionWords} words in CAPTION, ${CARD_TITLE_WORDS} in CARD TITLE, ${r.cardWords} in CARD and ${r.guideWords} in GUIDE.`
  ].join(' '))
  const outside = a.place ? [{ what: 'our page of the place', text: pageOf(a.place) }] : []
  return { prompt: 'growth.photo', question, outside, known: [question, ...outside.map(o => o.text)].join('\n') }
}

export function kitAsk(a: { partner: string, place: AskedPlace, picture: string }, r: ContentQueueRules): ContentAsk {
  const question = clean([
    `Write the message ${a.partner} can send to its own customers, now that ${a.place.name} can be booked on our site.`,
    'The page of what they offer is above, and what the picture that goes with it shows.',
    `At most ${r.kitWords} words in MESSAGE.`
  ].join(' '))
  const outside = [{ what: 'the page of what they offer', text: pageOf(a.place) }, { what: 'what their picture shows, in their words', text: ended(a.picture) || a.place.name }]
  return { prompt: 'growth.kit', question, outside, known: [question, ...outside.map(o => o.text)].join('\n') }
}
/** Said once when what it wrote can't be kept */
export const againWords = (problem: string) => `That can't be used. ${problem} Write every part again, following every rule, in the same form.`
