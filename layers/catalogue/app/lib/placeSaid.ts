/**
 * A place in the guest's own words (#1270, D470): "a quiet weekend near
 * Akosombo", "Akosombo, from Friday", "from Kumasi to Senchi". Read on the
 * phone from our own towns; loaded with a sheet, or after three letters of a
 * place. Pure; tests/unit/catalogue/place-said.test.ts.
 */
import type { NearFrom } from '../../shared/utils/nearYou'
import { START_PLACES } from '../../shared/utils/nearYou'
import { fromTown, searchTowns, TOWNS } from './ghanaTowns'

const NAMES = [...TOWNS.map(t => ({ ...t })), ...START_PLACES.filter(p => p.airport).map(p => ({ name: p.name, lat: p.lat, lng: p.lng }))]
  // The longest first, so Tema New Town isn't read as Tema
  .sort((a, b) => b.name.length - a.name.length)
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Words that say where to, and where they start: "from", or where they live */
const TO = 'near to|close to|near|in|at|around|by|to|towards'
const WANT = 'visit(?:ing)?|see(?:ing)?|explor(?:e|ing)|want|love'
const FROM = '(?:(?:starting|coming|leaving|driving)\\s+)?from|(?:(?:we|i)\\s+)?(?:(?:are|am)\\s+)?(?:live|living|based)\\s+in|(?:we(?:[\'’]?re|\\s+are)|i(?:[\'’]?m|\\s+am))\\s+in'
/** A town first, then what sort of trip: "Akosombo weekend for two", but not "my Kumasi colleagues" */
const LEADS = '(?=\\s*(?:$|[,.!?]|(?:weekend|trip|getaway|break|stay|day|for|this|next|on|in|with|from)(?!\\p{L})))'
/** So short that on their own they are more often another word */
const SHORT = 3
const words = (name: string) => esc(name).replace(/ /g, '[\\s-]+')
const [LONG, FEW] = [NAMES.filter(t => t.name.length > SHORT), NAMES.filter(t => t.name.length <= SHORT)].map(l => l.map(t => words(t.name)).join('|')) as [string, string]
const END = '(?=$|[^\\p{L}])'
const LINK = `(?:(?:${TO}|from|and|or|&)\\s+)`
/** "Accra to Akosombo": the first is where they start */
const ROUTE = new RegExp(`(?<!(?:near|in|at|around|by)\\s+)(?<![\\p{L}])(?:from\\s+)?(${LONG}|${FEW})(?=\\s+to\\s+(?:${LONG}|${FEW})${END})`, 'iu')
/** Every town out of the words, however it was said: these are what an address may carry. Ho, Wa and Ada go when "in" or "to" is before them, or written as a name */
const LEFT = [new RegExp(`(?<![\\p{L}])${LINK}*(?:${LONG})${END}`, 'giu'), new RegExp(`(?<![\\p{L}])${LINK}+(?:${FEW})${END}`, 'giu'), new RegExp(`(?<![\\p{L}])(?:${FEW})${END}`, 'gu')]

export interface PlaceSaid { to: NearFrom | null, from: NearFrom | null, /** The words said for each, to put another in their place */ toWas: string | null, fromWas: string | null, /** The words with every town taken out, for the days and who, and for an address: no place goes in one */ rest: string }

/** `bare`: a town's name counts wherever it stands, as in a box that asks where. Without it, by itself only as the first words ("Akosombo weekend for two") */
export function placeSaid(text: string, o: { bare?: boolean } = {}): PlaceSaid {
  let rest = text.normalize('NFC')
  const out: PlaceSaid = { to: null, from: null, toWas: null, fromWas: null, rest }
  const take = (re: RegExp) => {
    const m = re.exec(rest)
    if (!m) return null
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`
    return m[0]
  }
  const start = ROUTE.exec(rest)?.[1]
  if (start && (out.fromWas = take(ROUTE))) out.from = fromTown(NAMES.find(t => new RegExp(`^${words(t.name)}$`, 'iu').test(start))!)
  for (const t of NAMES) {
    const name = `${words(t.name)}${END}`
    if (!out.from && (out.fromWas = take(new RegExp(`(?<![\\p{L}])(?:${FROM})\\s+${name}`, 'iu')))) out.from = fromTown(t)
    if (!out.to && (out.toWas = take(new RegExp(`(?<![\\p{L}])(?:${t.name.length > SHORT ? `${TO}|${WANT}` : TO})\\s+${name}`, 'iu')))) out.to = fromTown(t)
  }
  if (!out.to) {
    const alone = (t: { name: string }) => o.bare ? new RegExp(`(?<![\\p{L}])${words(t.name)}${END}`, 'iu') : new RegExp(`(?<=^\\s*(?:(?:an?|the|our|my)\\s+)?)${words(t.name)}${LEADS}`, 'iu')
    const t = NAMES.find(t => t.name.length > SHORT && !!(out.toWas = take(alone(t))))
    if (t) out.to = fromTown(t)
  }
  for (const re of LEFT) rest = rest.replace(re, ' ')
  out.rest = rest.replace(/\s+([,.])/g, '$1').replace(/^[\s,.]+|[\s,]+$/g, '').replace(/^and(?:\s+|$)/i, '').replace(/\s+/g, ' ')
  return out
}

/** Towns for the letters typed so far, with the words as they would read once one is picked */
export function placesFor(text: string, typed: string, most = 3): Array<{ name: string, region: string, words: string }> {
  return searchTowns(typed, most).map(t => ({ name: t.name, region: t.region, words: `${text.slice(0, text.length - typed.length)}${t.name}` }))
}

/** A name cut at the letters typed, to mark them: "", "Akos", "ombo" */
export function matched(name: string, typed: string): [string, string, string] {
  const q = typed.trim().toLowerCase()
  const at = q ? ` ${name.toLowerCase()}`.search(new RegExp(`[\\s-]${esc(q)}`)) : -1
  return at < 0 ? [name, '', ''] : [name.slice(0, at), name.slice(at, at + q.length), name.slice(at + q.length)]
}

const DAY = '(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?'
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const DATE = `(?:the )?\\d{1,2}(?:st|nd|rd|th)?(?: of)? ${MONTH}(?: \\d{4})?`
const TILL = '(?:to|till|until|through|–|-)'
/** The day, taken out of the words, so another can be said in its place */
const WHEN = [
  '(?:(?:for|on|this|next|the|coming) )+weekend(?: after next)?', '(?:a )?mid-?week(?: escape)?',
  `(?:on |from |for )?(?:the )?\\d{1,2}(?:st|nd|rd|th)?(?: ${MONTH})? ?${TILL} ?${DATE}`,
  `(?:on |from |for )?(?:${DAY} )?${DATE}`, `(?:on |from |for )?${MONTH} \\d{1,2}(?:st|nd|rd|th)?`,
  `(?:on |from |for |this |next )*${DAY}(?: ?${TILL} ?(?:next )?${DAY})?`, '(?:from |for )?(?:today|tomorrow|tonight)', `in ${MONTH}`
].map(w => new RegExp(`(?<![\\p{L}\\d])(?:${w})(?![\\p{L}\\d])`, 'iu'))
/** `when` is one of the quick answers' names. "A quiet weekend" stays one for another weekend, and becomes a few days for midweek */
export function sayWhen(text: string, when: 'this weekend' | 'next weekend' | 'midweek'): string {
  let t = text.replace(new RegExp(`(?:(?:first|second|third|fourth|last) )?weekend (?:in|of) ${MONTH}`, 'iu'), 'weekend')
  for (const re of WHEN) t = t.replace(re, '')
  if (when === 'midweek') t = t.replace(/weekend/iu, 'few days')
  t = tidy(t)
  return t ? `${t}, ${when}` : when
}
const tidy = (s: string) => s.replace(/\s+([,.])/g, '$1').replace(/,(?:\s*,)+/g, ',').replace(/(?:^|\s)(?:a|an|the)(?=$|,)/i, '').replace(/^[\s,.]+|[\s,]+$/g, '').replace(/\s+/g, ' ')
const FEELS = /(?<!\p{L})(quiet|peaceful|calm|tranquil|lively|party|buzz(?:y|ing)?)(?!\p{L})/iu
/** Another feel in the place of the one said, or none */
export function sayFeel(text: string, feel: 'quiet' | 'lively' | null): string {
  if (!FEELS.test(text)) return feel ? `${tidy(text)}, ${feel}` : text
  return tidy(text.replace(FEELS, feel ?? ''))
}
