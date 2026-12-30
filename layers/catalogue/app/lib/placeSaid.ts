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
/** Words that say where to; "from" says where they start */
const TO = 'near to|close to|near|in|at|around|by|to|towards'
/** So short that on their own they are more often another word */
const SHORT = 3

export interface PlaceSaid { to: NearFrom | null, from: NearFrom | null, /** The words with the places taken out, for the days and who, and for an address: no place goes in one */ rest: string }

/** `bare`: a town's name by itself counts too ("Akosombo, from Friday"), as in a box that asks where */
export function placeSaid(text: string, o: { bare?: boolean } = {}): PlaceSaid {
  let rest = text.normalize('NFC')
  const out: PlaceSaid = { to: null, from: null, rest }
  const take = (re: RegExp) => {
    const m = re.exec(rest)
    if (!m) return false
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`
    return true
  }
  for (const t of NAMES) {
    const name = esc(t.name).replace(/ /g, '[\\s-]+')
    const end = '(?=$|[^\\p{L}])'
    if (!out.from && take(new RegExp(`(?<![\\p{L}])(?:(?:starting|coming|leaving|driving)\\s+)?from\\s+${name}${end}`, 'iu'))) out.from = fromTown(t)
    if (!out.to && take(new RegExp(`(?<![\\p{L}])(?:${TO})\\s+${name}${end}`, 'iu'))) out.to = fromTown(t)
  }
  if (o.bare && !out.to) {
    const t = NAMES.find(t => t.name.length > SHORT && take(new RegExp(`(?<![\\p{L}])${esc(t.name).replace(/ /g, '[\\s-]+')}(?=$|[^\\p{L}])`, 'iu')))
    if (t) out.to = fromTown(t)
  }
  out.rest = rest.replace(/\s+([,.])/g, '$1').replace(/^[\s,.]+|[\s,]+$/g, '').replace(/\s+/g, ' ')
  return out
}

/** What is being typed at the end of the words, once it looks like a place: after "near", "in", "to" or "from" and three letters. The page reads it with the same rule, so this file only loads then */
export { PLACE_BEING_TYPED } from '../../shared/utils/tripPlace'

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
