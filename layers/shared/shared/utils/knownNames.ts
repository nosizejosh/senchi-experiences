/**
 * Names out of words that go to an AI model (D239), pure. Only what can be
 * known: the names the caller gives, whole or in part, and Ghanaian day
 * names, which are somebody's whoever they are. A name nobody here knows still
 * gets through, so a form that may be read by a model also asks for none.
 */
export const DAY_NAMES = ['Kwadwo', 'Kwadjo', 'Kojo', 'Kwabena', 'Kobina', 'Kwaku', 'Kweku', 'Yaw', 'Yao', 'Kofi', 'Kwame', 'Kwamena', 'Kwamina', 'Kwasi', 'Kwesi', 'Adwoa', 'Adjoa', 'Abena', 'Araba', 'Akua', 'Ekua', 'Yaa', 'Efua', 'Afua', 'Ama', 'Akosua', 'Esi'] as const
/** What stands where a name was: the instructions of each desk that reads such words say what it means */
export const NAME_REMOVED = '[name removed]'

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** In a name field and nobody's name: "Mr and Mrs Mensah", "My wife", "The Owusu family" */
const NOBODY = new Set('mr mrs miss ms dr prof madam rev hon sir the and for with from our your his her their my wife husband mum mom dad mother father sister brother son daughter baby family friends friend group team party guest guests company school church office department ltd limited'.split(' '))
/** Names that are words too: taken for a name only with a capital */
const WORDS_TOO = new Set('patience grace blessing blessings comfort peace mercy joy hope gift prince princess precious favour favor charity faith love rose ruby pearl happy lucky goodwill good may june april august sunday monday friday wisdom justice innocent god promise prosper success victory king queen bright brown white black young rich best angel joyful gracious beauty pretty sunny sky river summer dawn eve star mark bill will frank'.split(' '))

/** Each name given, whole, and each of its parts of three letters or more, either side of a hyphen too, and every day name. Take contact details out first: an email can hold a name */
export function withoutNames(text: string, names: readonly string[]): string {
  const t = text.normalize('NFC')
  const parts = names.flatMap((n) => { const name = n.normalize('NFC').trim(); return [name, ...name.split(/\s+/), ...name.split(/[\s\-‐‑–]+/)] }).filter(p => p.length >= 3 && !NOBODY.has(p.toLowerCase().replace(/\.$/, '')))
  // "My wife" is nobody's name either, though it is two words
  const given = parts.filter(p => !p.toLowerCase().split(/\s+/).every(w => NOBODY.has(w.replace(/\.$/, ''))))
  const all = [...new Set([...DAY_NAMES, ...given])].sort((a, b) => b.length - a.length)
  return t.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${all.map(escaped).join('|')})(?![\\p{L}\\p{N}])`, 'giu'), m => WORDS_TOO.has(m.toLowerCase()) && !/^\p{Lu}/u.test(m) ? m : NAME_REMOVED)
    .replace(/\[name removed\](?:[\s-]+\[name removed\])+/g, NAME_REMOVED)
}
