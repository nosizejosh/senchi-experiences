/**
 * Names out of words that go to an AI model (D239), pure. Only what can be
 * known: the names the caller gives, whole or in part, and Ghanaian day
 * names, which are somebody's whoever they are. A name nobody here knows still
 * gets through, so a form that may be read by a model also asks for none.
 */
export const DAY_NAMES = ['Kwadwo', 'Kojo', 'Kwabena', 'Kobina', 'Kwaku', 'Kweku', 'Yaw', 'Yao', 'Kofi', 'Kwame', 'Kwamena', 'Kwasi', 'Kwesi', 'Adwoa', 'Adjoa', 'Abena', 'Akua', 'Yaa', 'Efua', 'Afua', 'Ama', 'Akosua', 'Esi'] as const
/** What stands where a name was: the instructions of each desk that reads such words say what it means */
export const NAME_REMOVED = '[name removed]'

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const TITLES = /^(?:Mr|Mrs|Miss|Dr|Prof|Madam|Rev|Hon|The)\.?$/i
/** Each name given and each of its parts of three letters or more, and every day name, whatever its capitals. Take contact details out first: an email can hold a name */
export function withoutNames(text: string, names: readonly string[]): string {
  const parts = [...new Set([...DAY_NAMES, ...names.flatMap(n => [n.trim(), ...n.trim().split(/\s+/)])].filter(p => p.length >= 3 && !TITLES.test(p)))].sort((a, b) => b.length - a.length)
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.map(escaped).join('|')})(?![\\p{L}\\p{N}])`, 'giu'), NAME_REMOVED).replace(/\[name removed\](?:\s+\[name removed\])+/g, NAME_REMOVED)
}
