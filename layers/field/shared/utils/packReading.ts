/**
 * A listing drafted by the Supply desk from a partner's words (#1104, D457):
 * reading its five lines, and what a person should look at before using them.
 * Pure, shared by the server and the page; unit-tested in
 * tests/unit/field/pack-reading.test.ts.
 */
export interface ListingDraft { title: string, what: string, included: string[], bring: string[], /** What the desk says to ask or look at */ check: string }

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
    else if (at && line.trim()) parts[at] = `${parts[at]} ${line.trim()}`.trim()
  }
  if (Object.keys(parts).length !== 5) return null
  return { title: none(parts.title!).replace(/[.]$/, ''), what: none(parts.what!), included: list(parts.included!), bring: list(parts.bring!), check: none(parts.check!) }
}

const drafted = (d: ListingDraft) => [d.title, d.what, ...d.included, ...d.bring].join('\n')
/** An amount of money, however it is written */
const MONEY = /(?:GH₵|GH¢|GHC|GHS|₵|¢|\$|£|€)\s?\d|\d\s*(?:cedis?|pesewas?|ghs|ghana cedis|dollars?)\b|\bcedis?\b/i
/** It wrote a price, though told not to: the draft is never shown (D457) */
export const writesPrice = (d: ListingDraft) => MONEY.test(drafted(d))

const NUMBERS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', fifteen: '15', twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', ninety: '90', hundred: '100', half: 'half' }
/** Every number in a text, digits or words; "one" alone says too little to count */
const numbersIn = (text: string) => [...text.toLowerCase().matchAll(/\d+(?:[.:]\d+)?|\b[a-z]+\b/g)].map(m => m[0]).flatMap(w => /^\d/.test(w) ? [w] : Object.hasOwn(NUMBERS, w) ? [NUMBERS[w]!] : [])
const CLAIMS = /\b(?:safe(?:ly|st|ty)?|licen[cs]ed?|insured|insurance|certified|official|approved|award\w*|guarantee[ds]?|famous|popular|best|finest|expert|experienced|professional|traditional|authentic|ancient|unforgettable)\b/gi

/**
 * What in a draft a person should look at: a number the partner didn't give,
 * and a claim that isn't theirs or that nobody here has checked. Words, for
 * reading beside it; the person decides
 */
export function toLookAt(d: ListingDraft, source: string): string[] {
  const text = drafted(d)
  const given = new Set(numbersIn(source))
  const numbers = [...new Set(numbersIn(text))].filter(n => n !== '1' && !given.has(n))
  const claims = [...new Set([...text.matchAll(CLAIMS)].map(m => m[0].toLowerCase()))]
  const said = source.toLowerCase()
  return [
    ...numbers.map(n => `"${n}" isn't a number they gave.`),
    ...claims.map(c => said.includes(c) ? `"${c}" is their word. Leave it out unless you checked it.` : `"${c}" isn't their word.`)
  ]
}
