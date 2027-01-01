/**
 * A reply to what a guest wrote, drafted by the Growth desk (#1361, D541).
 * Pure: what the desk is asked, and what its words are held to before a
 * person sees them. Broken twice, they are thrown away and our own words are
 * used (`draftReply()`). Its test set asks and judges with this same file
 * (`tests/ai/sets/growthReply.ts`). docs/code/87-review-replies.md
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { START_PLACES } from '../../../catalogue/shared/utils/nearYou'
import { namesSomeone, priceProblem } from '../../../pipeline/shared/utils/salesDesk'
import { NAME_REMOVED, withoutNames } from '../../../shared/shared/utils/knownNames'

/** What one draft is given and may be: limits on a mistake, not business rules */
export const DESK_REPLY = { words: 120, least: 6, letters: 2000 } as const
export interface RatedWords { name: string, stars: number, words: string }

/** Places a guest may write about and a reply may name: two capitals, and nobody */
const PLACES = `${START_PLACES.map(p => p.name).join(' ')} dodi adomi bridge dam island falls lake river mountain mountains hill hills beach pier jetty`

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
/** Money in any shape, and making up for something: a person answers that, never a draft */
const MONEY = /\p{Sc}|\bGH[SC]\b|\b(?:cedis?|pesewas?|refund\w*|money|cash|momo|discount\w*|voucher\w*|gift|store credit|compensat\w*|reimburs\w*|payment|paid|pay|pays|paying|charge[ds]?|charging|(?:the|its|a) costs?|costs? (?:us|nothing|\d)|no cost|prices?|priced|fees?|bill(?:ed|ing)?|deposit|free of charge|for free|complimentary|half off|something off|percent|out of pocket|my treat|amount|sum of|worth (?:far |much )?(?:less|more)|on (?:us|me|the house)|make (?:it|this|that) up|make up for|settle (?:it|this|that|up))\b/iu
/** Yes, no or maybe to what they asked for. That is a person's to say */
const ANSWERS_IT = /\b(?:approv\w+|agreed?|grant(?:ed)?|accept(?:ed)?|only fair|(?:that|it|this|which|request) is (?:more than |quite |very )?fair|entitled|deserve[sd]?|owed|owe|possible|impossible|eligible|policy|return (?:it|of|what|your)|returned|(?:it|all|some|part|everything) (?:of it |comes |goes |come |go )?back|comes? back to you|can't (?:do|give|offer|agree|change|return|help))\b/i
/** Somebody will do something, or it is settled, or "I" offer to. What a draft may say of "I" is that it read, is sorry or glad, and would like to talk */
const PROMISE = /\b(?:I|we|you|they|he|she|it|that|this|there|nobody|somebody|someone|everyone|(?:the|our|my) [\p{L}-]+(?: [\p{L}-]+)?)(?:'ll| will| won't| shall)\b(?! have been\b)|\b(?:am|is|are|'m|'re|'s) going to\b|\b(?:promise|guarantee|assure|make sure|making sure|ensure|rest assured|see to it|my word|in touch|(?:come|get|getting|coming) back to you|expect a call|must (?:not|never)|(?:never|not|n't) (?:be|happen) (?:like (?:this|that) )?again)\b|\bnext time\b|\b(?:fix|put|make|sort|set) (?:it|this|that|things)(?: all)?(?: right| out| up to you| better)?\b(?<!made? (?:it|this|that) better)|\blet me\b(?! know\b)|\bI (?:can|could|may|might|plan|intend|mean|aim|hope to|want to)\b(?! (?:see|hear|imagine|understand|tell|only|hear|know)\b)|\bI(?:'d| would) (?:be (?:happy|glad|able|willing) to|like to (?!talk|hear|understand|know|answer|listen|read|ask|learn)|love to (?!talk|hear|understand|know|answer|listen)|offer|suggest)\b|\bI(?:'m| am) (?:now |already |also )?(?!writing|asking|hoping|hearing|reading|thinking|wondering|sorry|very|so|really|glad)\p{L}+ing\b|\b(?:is|are|was|were|being) being \p{L}+|\banother (?:day|trip|cruise|lunch|date|time|chance)\b/iu
/** Words that come before "have" or "had" and make it nothing that was done */
const NOT_DONE = new Set(['you', 'would', 'could', 'should', 'might', 'may', 'must', 'to', 'not', 'will', 'who', 'never', 'nobody', 'd'])
const PARTICIPLES = /^(?:\p{L}{2,}ed|spoken|told|rung|written|sent|taken|brought|put|made|let|given|held|found|seen|had|gone|done|begun|set|got|heard|known|been|left|met|shown|dealt|sorted)$/iu
/** Who did something since: "The captain has apologised", "I've logged it". Of "I", only "I've read"; of the guest, whatever they told us */
function saysDone(text: string): boolean {
  for (const m of text.matchAll(/([\p{L}]+)(?:'(?:ve|s)|\s+(?:have|has|had))\s+((?:(?:now|already|since|just|also|all|both|been|not|never)\s+)*)(\p{L}+)/giu)) {
    if (NOT_DONE.has(m[1]!.toLowerCase()) || !PARTICIPLES.test(m[3]!)) continue
    if (/^I$/.test(m[1]!) && /^read$/i.test(m[3]!)) continue
    return true
  }
  return DONE.test(text)
}
const DONE = /\b(?:I|we)\s+(?:already\s+|now\s+|just\s+|since\s+|also\s+)*(?:spoke|talked|told|asked|called|rang|wrote|sent|booked|arranged|passed|raised|flagged|looked into|investigated|checked|fixed|changed|dealt|reported|reminded|warned|shared|logged|noted|followed up|had a word|made a note|brought|took|put)\b|\b(?:is|are|was|were) (?:now |since |already |been )*(?:fixed|sorted|dealt with|looked into|resolved|passed on|put right|warned|sacked|suspended|retrained|replaced|aware|on board now|with the (?:captain|team|crew))\b|\b(?:knows?|know) about it\b|\bnow\.(?=\s|$)/iu
/** Whose fault, a reason, or making it smaller: none of it is ours to draft */
const BLAME = /\b(?:faults?|to blame|blame|negligen\w*|liab\w+|careless\w*|lawyers?|insurance|misunderst\w+|unlucky|bad luck|mistakes?|let you down|failed you|should(?:n't| not)? have|known better|(?:was|were) wrong to|down to (?:the|our|him|her|them)|(?<=')s doing|did not do|didn't do|that is on|these things happen|(?:usually|normally|often|always) (?:very |quite |so )?(?:busy|wet|slow|late|goes|like)|because (?:of|the|it|we|they|he|she)|only (?:an?|\d+|[a-z]+ty|[a-z]+) (?:minutes?|hours?|bit)|held (?:you|it|the \p{L}+) up|traffic)\b/iu
/** D492: never another rating; nor a return, which is asking them to buy again */
const ASKS_RATING = /\b(?:google|tripadvisor|ratings?|score|rate (?:us|it|me|your)|(?:one|two|three|four|five|1|2|3|4|5|your|the|those|more|few) stars?(?! came)|(?:leave|write|post|change|update|edit|revis\w+|give|share) (?:us |me |your |a |another |that |the )*(?:review|rating|feedback|experience|what you gave)|what you gave|book (?:with (?:us|me) )?again|recommend (?:us|me)|tell your friends|(?:welcome|see|have) you (?:back|again|soon)|come (?:back|again)|visit (?:us )?again|try again|hope you(?:'ll)? (?:give|return))\b/i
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
  if (MONEY.test(bare) || priceProblem(bare, theirs) || Array.from(bare.match(/\d+/g) ?? []).some(n => !Array.from(theirs.match(/\d+/g) ?? []).includes(n))) return 'It says something about money, or gives a number nobody gave you. A person answers that.'
  if (ANSWERS_IT.test(bare)) return 'It says yes or no to what they ask for. A person answers that.'
  if (PROMISE.test(bare)) return 'It promises something, or says somebody will do something.'
  if (saysDone(bare)) return 'It says something was done. You don\'t know that.'
  if (BLAME.test(bare)) return 'It says whose fault it was, or makes it smaller.'
  if (ASKS_RATING.test(bare)) return 'It asks for a rating or another booking, or speaks about the stars.'
  if (/\b(?:we|our|ours|us)\b/i.test(bare.replace(/\bbetween us\b/gi, ''))) return 'It says "we". Write as one person, "I".'
  if (ROBOT.test(bare)) return 'It speaks about an assistant. Answer the guest alone.'
  if (/\b(?:lake-?side|water-?front|lake-?front)\b/i.test(bare)) return 'Senchi is 15 minutes from the lake, never on it.'
  // "Could I" is two capitals, and nobody's name
  if (withoutNames(bare, names) !== bare || namesSomeone(bare.replace(/\bI\b/g, 'i'), `${rated.map(r => named(r.name)).join(' ')} ${PLACES}`)) return 'It names a person.'
  return null
}
/** The whole message: the greeting and the sender are ours, with the names put in as it is copied */
export const deskReply = (body: string, brand: string) => `Hello [guest],\n\n${body.trim().replace(/\n{3,}/g, '\n\n')}\n\n[sender], ${brand}`
/** Said once when what it wrote can't be kept */
export const replyAgain = (problem: string) => `That can't be used. ${problem} Write the message again, following every rule.`
