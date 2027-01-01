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
/** A name however it is typed: any accent or none, with or without its dots and apostrophes, a space or a hyphen. Read against text in NFD */
const LETTER: Record<string, string> = { 'e': '[eɛ]\\p{M}*', 'o': '[oɔ]\\p{M}*', '\'': '[\'’]?', '.': '\\.?', ' ': '[\\s-]+', '&': '(?:&|and)' }
const folded = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ɛ/gi, 'e').replace(/ɔ/gi, 'o').replace(/’/g, '\'')
const words = (name: string) => [...folded(name).replace(/[\s-]+/g, ' ').trim()].map(c => LETTER[c.toLowerCase()] ?? (/\p{L}/u.test(c) ? `${c}\\p{M}*` : esc(c))).join('')
const END = '(?=$|[^\\p{L}\\p{M}\\d])'
const LINK = `(?:(?:${TO}|from|and|or|&)\\s+)`
/** A town by its name; a place of ours with or without its "the", as people say it */
const said = (t: Named) => t.kind ? `(?:the\\s+)?${words(t.name.replace(/^the /i, ''))}` : words(t.name)
const short = (t: Named) => t.name.length <= SHORT

/** How a list of names is found in words. `unclear`: known to be a place, and not which */
interface Reader { names: Named[], unclear: Set<Named>, route: RegExp, left: RegExp[] }
function reader(names: Named[], unclear = new Set<Named>()): Reader {
  const either = (l: Named[]) => l.map(said).join('|') || '(?!)'
  // Taken out wherever it stands, unless it could be another word: a short one, or a hotel's or a landmark's one word
  const loose = (t: Named) => short(t) || (!!t.kind && t.kind !== 'town' && !plainly(t.name).includes(' '))
  const [all, long, some] = [either(names), either(names.filter(t => !loose(t))), either(names.filter(loose))]
  return {
    names, unclear,
    /** "Accra to Akosombo": the first is where they start */
    route: new RegExp(`(?<!(?:near|in|at|around|by)\\s+)(?<![\\p{L}])(?:from\\s+)?(${all})(?=\\s+to\\s+(?:${all})${END})`, 'iu'),
    /** Every place out of the words, however it was said: these are what an address may carry. Ho, Wa and Ada go when "in" or "to" is before them, or written as a name */
    left: [new RegExp(`(?<![\\p{L}])${LINK}*(?:${long})${END}`, 'giu'), new RegExp(`(?<![\\p{L}])${LINK}+(?:${some})${END}`, 'giu'), new RegExp(`(?<![\\p{L}])(?:${some})${END}`, 'gu')]
  }
}

/** Names made of these alone say what a place is and not which: "near the market" is no one market, and "from Friday" is a day whatever the bar is called */
const ORDINARY = new Set(('the a an and of at in on by new old big small main central grand public private local national regional district municipal community government ghana north south east west '
  + 'town city village area road street junction roundabout station stop bus car lorry taxi park parking port harbour airport terminal toll gate bridge '
  + 'market mall shop shops supermarket plaza office post bank court library stadium field ground grounds hall centre center event events space '
  + 'hotel hotels hostel lodge guest house home resort apartment apartments bar pub club spa gym pool swimming restaurant cafe coffee bakery food kitchen spot place joint '
  + 'beach waterfront lakeside riverside seaside garden gardens zoo museum gallery art arts craft crafts culture cultural castle fort palace monument statue memorial lighthouse '
  + 'church mosque chapel school university college health hospital clinic polyclinic pharmacy chemist toilet toilets police fire ambulance fuel filling gas '
  + 'waterfall waterfalls falls lake river sea ocean lagoon island dam mountain hill hills forest nature cave viewpoint view sunset sunrise paradise '
  + 'quiet lively party family couple friends birthday wedding anniversary holiday weekend midweek week day days night nights morning evening today tomorrow tonight '
  + 'monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december').split(' '))
const plainly = (s: string) => folded(s).toLowerCase().replace(/['.]/g, '').replace(/&/g, 'and').replace(/[\s-]+/g, ' ').trim().replace(/^the /, '')
const TOWN_NAMES = new Set(NAMES.map(t => plainly(t.name)))
/** Ours by their plain names, worked out once for a list: a town's own name is the town, and an ordinary word stays one */
interface Ours { of: ProvenPlace[], all: Array<{ p: ProvenPlace, plain: string }>, /** Two with one name are for picking from a list */ clear: ProvenPlace[], unclear: Set<Named> }
let last: Ours | null = null
function oursOf(proven: ProvenPlace[]): Ours {
  if (last?.of === proven) return last
  const all = proven.map(p => ({ p, plain: plainly(p.name) }))
    .filter(({ plain }) => plain.length >= SHORT && !TOWN_NAMES.has(plain) && plain.split(/[^\p{L}\d]+/u).some(w => /^\d+$/.test(w) || (w.length > 1 && !ORDINARY.has(w))))
  const count = new Map<string, number>()
  for (const { plain } of all) count.set(plain, (count.get(plain) ?? 0) + 1)
  const once = (x: { plain: string }) => count.get(x.plain) === 1
  return last = { of: proven, all, clear: all.filter(once).map(x => x.p), unclear: new Set(all.filter(x => !once(x)).map(x => x.p)) }
}
const TOWNS_ALONE = reader(NAMES)
/** The towns, and those of ours whose name is somewhere in these words: the list is long, a sentence isn't */
function readerFor(text: string, proven: ProvenPlace[]): Reader {
  if (!proven.length) return TOWNS_ALONE
  const ours = oursOf(proven)
  const has = plainly(` ${text}`)
  const here = ours.all.filter(x => has.includes(x.plain)).map(x => x.p)
  return here.length ? reader([...NAMES, ...here].sort((a, b) => b.name.length - a.name.length), ours.unclear) : TOWNS_ALONE
}

export interface PlaceSaid { to: NearFrom | null, from: NearFrom | null, /** The words said for each, to put another in their place; there with no `to` when two places have that name */ toWas: string | null, fromWas: string | null, /** The words with every town taken out, for the days and who, and for an address: no place goes in one */ rest: string }

/** `proven`: the places our scouts proved, understood as our towns are. `bare`: a town's name counts wherever it stands, as in a box that asks where. Without it, by itself only as the first words ("Akosombo weekend for two") */
export function placeSaid(text: string, o: { bare?: boolean, proven?: ProvenPlace[] } = {}): PlaceSaid {
  const { names, unclear, route, left } = readerFor(text, o.proven ?? [])
  let rest = text.normalize('NFD')
  const out: PlaceSaid = { to: null, from: null, toWas: null, fromWas: null, rest }
  const take = (re: RegExp) => {
    const m = re.exec(rest)
    if (!m) return null
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`
    return m[0].normalize('NFC')
  }
  /** Two with one name: the words are known to be a place, so no town inside them is read instead, and nobody guesses which */
  const put = (which: 'to' | 'from', was: string | null, t: Named) => {
    if (!was) return
    out[`${which}Was`] = was
    if (!unclear.has(t)) out[which] = fromTown(t)
  }
  const start = route.exec(rest)?.[1]
  if (start) put('from', take(route), names.find(t => new RegExp(`^${said(t)}$`, 'iu').test(start))!)
  for (const t of names) {
    const name = `${said(t)}${END}`
    if (!out.from) put('from', take(new RegExp(`(?<![\\p{L}])(?:${FROM})\\s+${name}`, 'iu')), t)
    if (!out.to) put('to', take(new RegExp(`(?<![\\p{L}])(?:${short(t) ? TO : `${TO}|${WANT}`})\\s+${name}`, 'iu')), t)
  }
  if (!out.to && !out.toWas) {
    for (const t of names) {
      if (short(t)) continue
      put('to', take(o.bare ? new RegExp(`(?<![\\p{L}])${said(t)}${END}`, 'iu') : new RegExp(`(?<=^\\s*(?:(?:an?|the|our|my)\\s+)?)${said(t)}${LEADS}`, 'iu')), t)
      if (out.toWas) break
    }
  }
  for (const re of left) rest = rest.replace(re, ' ')
  out.rest = rest.normalize('NFC').replace(/\s+([,.])/g, '$1').replace(/^[\s,.]+|[\s,]+$/g, '').replace(/^and(?:\s+|$)/i, '').replace(/\s+/g, ' ')
  return out
}

/** Places for the letters typed so far, with the words as they would read once one is picked. Of ours, those the words alone would find again */
export function placesFor(text: string, typed: string, proven: ProvenPlace[] = [], most = 3): Array<{ name: string, region: string, kind?: ProvenPlace['kind'], words: string }> {
  return searchTowns(typed, most, null, proven.length ? oursOf(proven).clear : []).map(t => ({ name: t.name, region: t.region, ...(t.kind ? { kind: t.kind } : {}), words: `${text.slice(0, text.length - typed.length)}${t.name}`.replace(/\bthe the /i, 'the ') }))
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
