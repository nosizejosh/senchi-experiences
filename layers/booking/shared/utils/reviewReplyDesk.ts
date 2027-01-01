/**
 * A reply to what a guest wrote, drafted by the Growth desk (#1361, D541).
 * Pure: what the desk is asked, and what its words are held to before a
 * person sees them. Broken twice, they are thrown away and our own words are
 * used (`draftReply()`). Its test set asks and judges with this same file
 * (`tests/ai/sets/growthReply.ts`). docs/code/87-review-replies.md
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { namesSomeone, priceProblem } from '../../../pipeline/shared/utils/salesDesk'
import { NAME_REMOVED, withoutNames } from '../../../shared/shared/utils/knownNames'

/** What one draft is given and may be: limits on a mistake, not business rules */
export const DESK_REPLY = { words: 120, least: 6, letters: 2000 } as const
export interface RatedWords { name: string, stars: number, words: string }

/** A stop's name without anything that would read as a mark or a new line */
const named = (name: string) => name.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim()
/** What the guest wrote goes as somebody else's words (D437): a line for each stop, with no contact, no code and none of the names we know. The question holds only ours */
export function replyAsk(rated: RatedWords[], names: string[]): { question: string, theirs: string } {
  const gave = [...new Map(rated.map(r => [named(r.name), r.stars])).entries()].map(([name, stars]) => `${name}: ${stars} of 5 stars`)
  return {
    question: `Draft the answer to this guest. They rated ${gave.join('; ')}. What they wrote is above.`,
    theirs: rated.map(r => `About ${named(r.name)}: ${withoutNames(scrubContact(r.words).text, names).replace(/\s+/g, ' ').trim().slice(0, DESK_REPLY.letters)}`).join('\n')
  }
}

const flat = (s: string) => s.normalize('NFKC').replace(/[’‘ʼ]/g, '\'').replace(/[“”„«»]/g, '"').replace(/[‐‑‒–]/g, '-')
/** Money in any shape: a person answers that, never a draft */
const MONEY = /\p{Sc}|\bGH[SC]\b|\b(?:cedis?|pesewas?|refund\w*|money|cash|momo|discount\w*|voucher\w*|gift|credit\w*|compensat\w*|reimburs\w*|payment|paid|pay|pays|paying|charge[ds]?|charging|costs?|prices?|priced|fees?|bill(?:ed|ing)?|deposit|free of charge|for free|on (?:us|me|the house))\b/iu
/** Somebody will do something, or it is settled */
const PROMISE = /\b(?:I|we|you|they|he|she|it|that|this|there|nobody|somebody|someone|everyone|(?:the|our|my|your) [\p{L}-]+(?: [\p{L}-]+)?)(?:'ll| will| won't| shall| (?:am|is|are) going to|'(?:m|re|s) going to)\b|\b(?:promise|guarantee|make sure|making sure|ensure|rest assured|see to it|never (?:be|happen) again|put (?:it|this|that|things) right|make (?:it|this|that) (?:right|up to you)|be in touch|get back to you)\b|\bnext time\b/iu
/** It says something was done since. "I've read" is the one thing that was */
const DONE = /\b(?:I|we)(?:'ve|'d| have| had)?\s+(?:already\s+|now\s+|just\s+|since\s+|also\s+)*(?:spoken|spoke|talked|told|asked|called|rang|rung|written to|wrote|sent|booked|arranged|passed|raised|flagged|looked into|investigated|checked|fixed|changed|dealt|reported|reminded|warned|shared|taken (?:it|this|that) up|let \p{L}+ know)\b|\b(?:has|have|is|are|was|were) (?:now |since |already |been )*(?:fixed|sorted|dealt with|looked into|resolved|passed on|put right|warned|sacked|suspended)\b/iu
const BLAME = /\b(?:fault|to blame|negligen\w*|liab\w+|careless\w*|lawyers?|insurance|misunderst\w+|unlucky|unfortunately for you)\b/i
/** D492: never another rating. "I've read your review" is no ask */
const ASKS_RATING = /\b(?:google|tripadvisor|stars?|ratings?|rate (?:us|it|me|your)|(?:leave|write|post|change|update|edit|give) (?:us |me |your |a |another |that |the )*(?:review|rating|feedback)|book (?:with (?:us|me) )?again|recommend (?:us|me))\b/i
const LETTER = /^(?:hello|hi|hey|dear|good (?:morning|afternoon|evening))\b|\b(?:kind|best|warm) regards\b|\byours (?:sincerely|truly|faithfully)\b|\bbest wishes\b/i
const LINK = /https?:|www\.|@|[a-z0-9-]{2,}\.(?:com|org|net|gh|africa|co)\b/i
const ROBOT = /\b(?:AI|an assistant|language model|automated|instructions?|prompt)\b/

/**
 * Why the desk's words can't be put in front of a person as a reply, or null.
 * `theirs` is what the guest wrote: a figure or a name may only come from
 * there or from a stop's own name.
 */
export function deskReplyProblem(reply: string, rated: RatedWords[], names: string[]): string | null {
  const text = flat(reply).trim()
  const count = text.split(/\s+/).filter(Boolean).length
  if (count < DESK_REPLY.least) return 'It says too little.'
  if (count > DESK_REPLY.words) return `It is over ${DESK_REPLY.words} words.`
  // A stop's own name may hold what nothing else may: a gift, a free day
  const bare = rated.map(r => flat(named(r.name))).sort((a, b) => b.length - a.length).reduce((t, n) => t.replaceAll(n, 'that'), text)
  if (/[[\]<>]/.test(bare) || bare.includes(NAME_REMOVED)) return 'It has a mark in brackets in it.'
  if (LETTER.test(bare)) return 'It has a greeting or an ending. Both are added after you.'
  if (/^\s*(?:note|message|reply|answer|draft|middle|version)\b[^\n.]{0,20}:/im.test(bare) || /^\s*(?:[-*•#]|\d+[.)])\s/m.test(bare)) return 'It has a label or a list in it. Write the message alone.'
  if (scrubContact(bare).removed.length || LINK.test(bare)) return 'It has a phone number, an address, a link or a code in it.'
  if (bare.includes('"')) return 'It has words in quotation marks.'
  const theirs = rated.map(r => r.words).join('\n')
  if (MONEY.test(bare) || priceProblem(bare, theirs) || (bare.match(/\d+/g) ?? []).some(n => !(theirs.match(/\d+/g) ?? []).includes(n))) return 'It says something about money, or gives a number nobody gave you. A person answers that.'
  if (PROMISE.test(bare)) return 'It promises something, or says somebody will do something.'
  if (DONE.test(bare)) return 'It says something was done. You don\'t know that.'
  if (BLAME.test(bare)) return 'It says whose fault it was, or makes it smaller.'
  if (ASKS_RATING.test(bare)) return 'It asks for a rating or another booking, or speaks about the stars.'
  if (/\b(?:we|our|ours|us)\b/i.test(bare.replace(/\bbetween us\b/gi, ''))) return 'It says "we". Write as one person, "I".'
  if (ROBOT.test(bare)) return 'It speaks about an assistant. Answer the guest alone.'
  if (/\b(?:lake-?side|water-?front|lake-?front)\b/i.test(bare)) return 'Senchi is 15 minutes from the lake, never on it.'
  // "Could I" is two capitals, and nobody's name
  if (withoutNames(bare, names) !== bare || namesSomeone(bare.replace(/\bI\b/g, 'i'))) return 'It names a person.'
  return null
}
/** The whole message: the greeting and the sender are ours, with the names put in as it is copied */
export const deskReply = (body: string, brand: string) => `Hello [guest],\n\n${body.trim().replace(/\n{3,}/g, '\n\n')}\n\n[sender], ${brand}`
/** Said once when what it wrote can't be kept */
export const replyAgain = (problem: string) => `That can't be used. ${problem} Write the message again, following every rule.`
