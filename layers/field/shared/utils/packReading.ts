/**
 * A listing drafted by the Supply desk from a partner's words (#1104, D457):
 * reading its five lines, and what a person should look at before using them.
 * Pure, shared by the server and the page; unit-tested in
 * tests/unit/field/pack-reading.test.ts.
 */
export interface ListingDraft { title: string, what: string, included: string[], bring: string[], /** What the desk says to ask or look at */ check: string }

/** What the desk is given to read, as someone else's words (D437): the pack's own list first, then the partner's words */
export const packOutside = (included: string[], words: string) => [
  { what: 'the pack\'s own list of what is included', text: included.join('\n') || 'nothing yet' },
  { what: 'what the partner said, as a scout wrote it down', text: words }
]

const LABELS = { 'title': 'title', 'what happens': 'what', 'included': 'included', 'bring': 'bring', 'check': 'check' } as const
type Part = typeof LABELS[keyof typeof LABELS]
const none = (v: string) => /^(?:none|nothing|n\/a|-)?[.]?$/i.test(v) ? '' : v
const list = (v: string) => [...new Set(none(v).split(/\s*;\s*/).map(x => x.replace(/[.]$/, '').trim()).filter(x => none(x)))]

/** Its five lines, whatever case or marks they come in; null when it wrote something else, or no title and nothing that happens */
export function readDraftLines(reply: string): ListingDraft | null {
  const parts: Partial<Record<Part, string>> = {}
  let at: Part | null = null
  for (const line of reply.split(/\r?\n/)) {
    const m = /^[\s*#>-]*(title|what happens|included|bring|check)\s*\**\s*:\s*\**\s*(.*)$/i.exec(line)
    if (m) {
      at = LABELS[m[1]!.toLowerCase() as keyof typeof LABELS]
      if (at in parts) return null
      parts[at] = m[2]!.trim()
    }
    else if (at && line.trim()) {
      // A list written with a mark on each line is still a list
      const item = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line)?.[1]
      parts[at] = item != null && (at === 'included' || at === 'bring') && parts[at] ? `${parts[at]}; ${item.trim()}` : `${parts[at]} ${(item ?? line).trim()}`.trim()
    }
  }
  if (Object.keys(parts).length !== 5) return null
  return { title: none(parts.title!).replace(/[.]$/, ''), what: none(parts.what!), included: list(parts.included!), bring: list(parts.bring!), check: none(parts.check!) }
}

const drafted = (d: ListingDraft) => [d.title, d.what, ...d.included, ...d.bring].join('\n')
const CURRENCY = 'GH₵|GH¢|GHC|GHS|GH|₵|¢|\\$|£|€|USD'
const AFTER = `(?:${CURRENCY}|cedis?|pesewas?|ghana(?: cedis?)?|dollars?|pounds?|euros?)(?![a-z])`
/** An amount of money: a currency beside a number, "cedis" at all, or a number for each */
const MONEY = new RegExp(`(?:${CURRENCY}|\\bghana)\\s?\\d|\\d\\s*${AFTER}|\\b(?:cedis?|pesewas?)\\b|\\d\\s*(?:/-|/=)|\\d\\s*(?:each\\b|(?:per|a|for (?:each|one|a)|for every)\\s*(?:person|head|guest|adult|child|group|couple|family|boat|trip)\\b)`, 'i')
const PAID = new RegExp(`(?:${CURRENCY}|\\bghana)\\s?(\\d[\\d,.]*\\d|\\d)|(\\d[\\d,.]*\\d|\\d)\\s*${AFTER}`, 'gi')
const COUNTS = '\\s*-?\\s*(?:minutes?|mins?|hours?|hrs?|days?|nights?|weeks?|months?|years?|people|persons|guests?|adults?|children|kids|places|metres?|meters?|km|kilomet(?:re|er)s?|miles?|steps|[ap]\\.?m\\b|o\'clock)'
const plain = (n: string) => n.replace(/,/g, '').replace(/\.0+$/, '')
/** What the partner gave as money, as plain numbers */
const paid = (source: string) => [...new Set([...source.matchAll(PAID)].map(m => plain(m[1] ?? m[2]!)))]
/** It wrote a price, though told not to: an amount, or a number the partner gave as money that counts nothing else. The draft is never shown (D457) */
export function writesPrice(d: ListingDraft, source = ''): boolean {
  const text = drafted(d)
  return MONEY.test(text) || paid(source).some(n => new RegExp(`(?<![\\d.,])${n.replace('.', '\\.')}(?![\\d]|[.,]\\d|${COUNTS})`, 'i').test(text.replace(/(\d),(?=\d{3})/g, '$1')))
}

const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const NUMBERS: Record<string, string> = { ...Object.fromEntries(UNITS.map((w, i) => [w, String(i + 1)])), ...Object.fromEntries(TENS.map((w, i) => [w, String((i + 2) * 10)])), hundred: '100', thousand: '1000', half: 'half' }
/** Every number in a text, digits or words */
const numbersIn = (text: string) => [...text.toLowerCase().matchAll(/\d+(?:[.:]\d+)?|\b[a-z]+\b/g)].map(m => m[0]).flatMap(w => /^\d/.test(w) ? [w] : Object.hasOwn(NUMBERS, w) ? [NUMBERS[w]!] : [])
/** "One" counts something only before a length or a distance: "one hour", "an hour" and "1 hour" are the same */
const ones = (text: string) => [...text.toLowerCase().matchAll(/\b(?:1|one|an?|the)[\s-]+(?:whole |full )?(minute|hour|day|night|week|month|year|metre|meter|km|kilometre|kilometer|mile)\b/g)].map(m => m[1]!)
const CLAIMS = /\b(?:safe(?:ly|st|ty)?|licen[cs]ed?|insured|insurance|certified|official|approved|award\w*|guarantee[ds]?|famous|popular|best|finest|expert|experienced|professional|traditional|authentic|ancient|unforgettable)\b/gi
const TALK = /\b(?:free|half[- ]price|discount\w*|refund\w*|costs?|prices?|fees?|pay(?:s|ing|ment)?|charges?|\d+\s?(?:%|per ?cent))(?![a-z])/gi
/** A part of what they said that is about money */
const ABOUT_MONEY = new RegExp(`${AFTER}|\\b(?:can do|price|charge|pay|cost|fee|discount|money)\\b`, 'i')

/**
 * What in a draft a person should look at: a number the partner didn't give,
 * one they said about money, a word about paying, and a claim that isn't
 * theirs or that nobody here has checked. The person decides
 */
export function toLookAt(d: ListingDraft, source: string): string[] {
  const text = drafted(d)
  const given = new Set(numbersIn(source))
  const about = source.split(/[;,\n]|[.!?](?=\s|$)/).filter(x => ABOUT_MONEY.test(x)).join('\n')
  const money = new Set(numbersIn(about))
  const seen = (all: Iterable<string>) => [...new Set([...all].map(x => x.toLowerCase()))]
  const numbers = seen(numbersIn(text.replace(/half[- ]price/gi, ''))).filter(n => n !== '1')
  const lengths = seen(ones(text)).filter(u => !ones(source).includes(u))
  const said = source.toLowerCase()
  return [
    ...numbers.filter(n => !given.has(n)).map(n => `"${n}" isn't a number they gave.`),
    ...lengths.map(u => `They didn't say one ${u}.`),
    ...numbers.filter(n => money.has(n)).map(n => `They said "${n}" about money. No price goes here.`),
    ...seen([...text.matchAll(TALK)].map(m => m[0])).map(w => `"${w}" is about paying. The price is the pack's alone.`),
    ...seen([...text.matchAll(CLAIMS)].map(m => m[0])).map(c => said.includes(c) ? `"${c}" is their word. Leave it out unless you checked it.` : `"${c}" isn't their word.`)
  ]
}
