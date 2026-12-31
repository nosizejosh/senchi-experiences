/**
 * A place in the guest's own words (#1270, D470): "a quiet weekend near
 * Akosombo", "Akosombo, from Friday", "from Kumasi to Senchi". Read on the
 * phone from our own towns, and the places our scouts proved (#1321, D483);
 * loaded with a sheet, or after three letters of a place. Pure; tests/unit/catalogue/place-said.test.ts.
 */
import type { NearFrom } from '../../shared/utils/nearYou'
import { START_PLACES } from '../../shared/utils/nearYou'
import { fromTown, searchTowns, TOWNS, type ProvenPlace } from './ghanaTowns'

interface Named { name: string, lat: number, lng: number, kind?: ProvenPlace['kind'] }
const NAMES: Named[] = [...TOWNS.map(({ name, lat, lng }) => ({ name, lat, lng })), ...START_PLACES.filter(p => p.airport).map(p => ({ name: p.name, lat: p.lat, lng: p.lng }))]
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
const words = (name: string) => esc(name).replace(/ /g, '[\\s-]+').replace(/['’]/g, '[\'’]')
const END = '(?=$|[^\\p{L}])'
const LINK = `(?:(?:${TO}|from|and|or|&)\\s+)`
/** How a list of names is found in words. A name that could be another word, `few`, counts only after "in" or "to", or written as a name */
interface Reader { names: Named[], few: (t: Named) => boolean, route: RegExp, left: RegExp[] }
function reader(names: Named[], few: (t: Named) => boolean, gone: Named[] = names): Reader {
  const either = (l: Named[]) => l.map(t => said(t)).join('|') || '(?!)'
  const [all, long, some] = [either(names), either(gone.filter(t => !few(t))), either(gone.filter(few))]
  return {
    names, few,
    /** "Accra to Akosombo": the first is where they start */
    route: new RegExp(`(?<!(?:near|in|at|around|by)\\s+)(?<![\\p{L}])(?:from\\s+)?(${all})(?=\\s+to\\s+(?:${all})${END})`, 'iu'),
    /** Every place out of the words, however it was said: these are what an address may carry. Ho, Wa and Ada go when "in" or "to" is before them, or written as a name */
    left: [new RegExp(`(?<![\\p{L}])${LINK}*(?:${long})${END}`, 'giu'), new RegExp(`(?<![\\p{L}])${LINK}+(?:${some})${END}`, 'giu'), new RegExp(`(?<![\\p{L}])(?:${some})${END}`, 'gu')]
  }
}
/** A town by its name; a place of ours with or without its "the", as people say it */
const said = (t: Named) => t.kind ? `(?:the\\s+)?${words(t.name.replace(/^the /i, ''))}` : words(t.name)
const TOWNS_ALONE = reader(NAMES, t => t.name.length <= SHORT)

/** Names made of these alone say what a place is and not which: "near the market" is no one market, and "from Friday" is a day whatever the bar is called */
const ORDINARY = new Set(('the a an and of at in on new old big main central public town city village area junction station stop '
  + 'market mall shop shops supermarket hotel hotels hostel lodge guest house resort apartment apartments bar restaurant beach park garden gardens zoo museum castle fort palace '
  + 'church school university college hospital clinic polyclinic pharmacy toilet toilets police fire ambulance fuel filling gas '
  + 'waterfall waterfalls falls lake river sea island bridge dam mountain hill forest cave viewpoint '
  + 'quiet lively party family couple birthday holiday weekend midweek week day days night nights morning evening today tomorrow tonight '
  + 'monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december').split(' '))
const plainly = (s: string) => s.normalize('NFC').toLowerCase().replace(/[’']/g, '\'').replace(/[\s-]+/g, ' ').trim()
const bare = (name: string) => plainly(name).replace(/^the /, '')
/** Said in a sentence, it can only be this place. Two with one name are for picking from a list, and a town's own name is the town */
function clearNames(proven: ProvenPlace[]): Set<ProvenPlace> {
  const by = Map.groupBy(proven.filter(p => isName(p.name)), p => bare(p.name))
  for (const t of NAMES) by.delete(plainly(t.name))
  return new Set([...by.values()].filter(l => l.length === 1).map(l => l[0]!))
}
const isName = (name: string) => bare(name).length > SHORT && bare(name).split(/[^\p{L}\d']+/u).some(w => w.length > 1 && !/^\d+$/.test(w) && !ORDINARY.has(w))
let clear: { of: ProvenPlace[], names: Set<ProvenPlace> } | null = null
const clearOf = (proven: ProvenPlace[]) => (clear?.of === proven ? clear : clear = { of: proven, names: clearNames(proven) }).names
/** The towns, and those of ours whose name is somewhere in these words: the list is long, a sentence isn't */
function readerFor(text: string, proven: ProvenPlace[]): Reader {
  const has = ` ${plainly(text)} `
  const here = proven.filter(p => has.includes(bare(p.name)) && isName(p.name))
  if (!here.length) return TOWNS_ALONE
  const longest = (l: Named[]) => l.sort((a, b) => b.name.length - a.name.length)
  const known = clearOf(proven)
  // A hotel's or a landmark's one word may be an ordinary one, as Ho and Wa may
  return reader(longest([...NAMES, ...here.filter(p => known.has(p))]), t => t.name.length <= SHORT || (!!t.kind && t.kind !== 'town' && !bare(t.name).includes(' ')), longest([...NAMES, ...here]))
}

export interface PlaceSaid { to: NearFrom | null, from: NearFrom | null, /** The words said for each, to put another in their place */ toWas: string | null, fromWas: string | null, /** The words with every town taken out, for the days and who, and for an address: no place goes in one */ rest: string }

/** `proven`: the places our scouts proved, understood as our towns are. `bare`: a town's name counts wherever it stands, as in a box that asks where. Without it, by itself only as the first words ("Akosombo weekend for two") */
export function placeSaid(text: string, o: { bare?: boolean, proven?: ProvenPlace[] } = {}): PlaceSaid {
  const { names, few, route, left } = readerFor(text, o.proven ?? [])
  let rest = text.normalize('NFC')
  const out: PlaceSaid = { to: null, from: null, toWas: null, fromWas: null, rest }
  const take = (re: RegExp) => {
    const m = re.exec(rest)
    if (!m) return null
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`
    return m[0]
  }
  const start = route.exec(rest)?.[1]
  if (start && (out.fromWas = take(route))) out.from = fromTown(names.find(t => new RegExp(`^${said(t)}$`, 'iu').test(start))!)
  for (const t of names) {
    const name = `${said(t)}${END}`
    if (!out.from && (out.fromWas = take(new RegExp(`(?<![\\p{L}])(?:${FROM})\\s+${name}`, 'iu')))) out.from = fromTown(t)
    if (!out.to && (out.toWas = take(new RegExp(`(?<![\\p{L}])(?:${few(t) ? TO : `${TO}|${WANT}`})\\s+${name}`, 'iu')))) out.to = fromTown(t)
  }
  if (!out.to) {
    const alone = (t: Named) => o.bare ? new RegExp(`(?<![\\p{L}])${said(t)}${END}`, 'iu') : new RegExp(`(?<=^\\s*(?:(?:an?|the|our|my)\\s+)?)${said(t)}${LEADS}`, 'iu')
    const t = names.find(t => !few(t) && !!(out.toWas = take(alone(t))))
    if (t) out.to = fromTown(t)
  }
  for (const re of left) rest = rest.replace(re, ' ')
  out.rest = rest.replace(/\s+([,.])/g, '$1').replace(/^[\s,.]+|[\s,]+$/g, '').replace(/^and(?:\s+|$)/i, '').replace(/\s+/g, ' ')
  return out
}

/** Places for the letters typed so far, with the words as they would read once one is picked. Of ours, those the words alone would find again */
export function placesFor(text: string, typed: string, proven: ProvenPlace[] = [], most = 3): Array<{ name: string, region: string, kind?: ProvenPlace['kind'], words: string }> {
  const known = proven.length ? [...clearOf(proven)] : []
  return searchTowns(typed, most, null, known).map(t => ({ name: t.name, region: t.region, ...(t.kind ? { kind: t.kind } : {}), words: `${text.slice(0, text.length - typed.length)}${t.name}`.replace(/\bthe the /i, 'the ') }))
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
