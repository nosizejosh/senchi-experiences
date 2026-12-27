/**
 * The chat after a yes (#982, D409), the parts the server and the page share.
 * Pure and unit-tested.
 */

/** The most letters in one message. The database allows twice that, for the words put in place of what is left out */
export const CHAT_MOST = 500

export const REPORT_REASONS = {
  uncomfortable: 'They made me uncomfortable',
  money: 'They asked for money',
  under_18: 'They seem to be under 18',
  not_who: 'They aren\'t who they say',
  other: 'Something else'
} as const
export type ReportReason = keyof typeof REPORT_REASONS

export type LeftOut = 'number' | 'email' | 'link'
/** Said to both, under a message something was left out of */
export const LEFT_OUT_WORDS: Record<LeftOut, string> = { number: 'a phone number', email: 'an email', link: 'a link' }
export const leftOutWords = (left: LeftOut[]) => left.map(l => LEFT_OUT_WORDS[l]).join(' and ')

const DIGIT = '(?:zero|oh|nought|one|two|three|four|five|six|seven|eight|nine|double|triple|\\d)'
/** A date or a time, whole: 27/12, 27/12/2026, 2026-12-27, 07:30, 10.30. Never a piece of something longer */
const DAY = '(?:0?[1-9]|[12]\\d|3[01])'
const MON = '(?:0?[1-9]|1[0-2])'
const WHEN = new RegExp(`(?<!\\d|\\d[.:/])(?:20\\d\\d-${MON}-${DAY}|${DAY}([/.-])${MON}\\1(?:20)?\\d\\d|${DAY}/${MON}|(?:[01]?\\d|2[0-3])[:.][0-5]\\d)(?!\\d|[.:/]\\d)`, 'g')
const digits = (t: string) => t.replace(/\D/g, '')
/** Said after an @, they are when or where to meet, not a handle */
const NOT_A_HANDLE = '(?!(?:noon|midday|midnight|dawn|sunrise|sunset|breakfast|lunch|dinner|reception|home|the|gate|jetty|\\d+(?:am|pm)?)\\b)'
/**
 * A message with numbers, emails, links and handles taken out. It catches
 * what people write, spelled-out numbers, "ama at gmail dot com" and "my IG
 * is ama_k" too, and the start of a number sent alone. Dates, times and
 * prices stay. Someone set on it will find a way: blocking and reporting are
 * the real protection.
 */
export function cleanChat(raw: unknown): { text: string, left: LeftOut[] } {
  const left = new Set<LeftOut>()
  const out = (l: LeftOut) => () => {
    left.add(l)
    return `[${l} left out]`
  }
  let text = typeof raw === 'string'
    ? raw.normalize('NFKC').replace(/[\u200B-\u200F\u2060\uFEFF]/g, '').replace(/(\d)\uFE0F?\u20E3/gu, '$1').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
    : ''
  text = text
    .replace(/[\w.%+-]+\s?@\s?[a-z][\w-]*(?:\s?\.[a-z]{2,})+/gi, out('email'))
    .replace(/\b[\w.%+-]+\s*(?:\(at\)|\[at\]|\bat\b)\s*(?:gmail|yahoo|hotmail|outlook|icloud|proton(?:mail)?)\b(?:\s*(?:\.|dot|\(dot\))\s*(?:com|co|uk|me))*/gi, out('email'))
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, out('link'))
    .replace(/\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|me|gh|uk|app|link|ly|info|biz|africa|chat|gg|tv)\b(?:\/\S*)?/gi, out('link'))
    .replace(new RegExp(`(^|[\\s:,(])@ ?${NOT_A_HANDLE}[\\w.]{3,}`, 'gi'), (_m, before: string) => `${before}${out('link')()}`)
    // "My IG is ama_k", "snap: ama_k99"
    .replace(/\b(ig|insta|instagram|snap|snapchat|telegram|tiktok|tik tok|twitter|facebook|fb)\b((?: (?:name|handle|id|user ?name))?(?: ?[:=-] ?| is | )@?)(?=[\w.]*[_.\d][\w.]*)(?!\d+\b)[a-z\d_][\w.]{2,}\w/gi, (_m, app: string, between: string) => `${app}${between.replace('@', '')}${out('link')()}`)
    // Seven digits or more, however they are spaced, once the dates and times in them are set aside
    .replace(/(?:\+|\b)?\(?\d(?:[\s().,/:*_-]{0,3}\d){6,}/g, m => digits(m.replace(WHEN, ' ')).length >= 7 ? out('number')() : m)
    .replace(new RegExp(`\\b${DIGIT}(?:[\\s,.-]+${DIGIT}){5,}\\b`, 'gi'), m => /[a-z]/i.test(m) ? out('number')() : m)
  // "0244 then 123 456": in pieces, and one of them starts as a number does
  const pieces = text.replace(WHEN, ' ').match(/(?<![\d.,])\+?\d{3,}(?![\d.,]*\d)/g) ?? []
  if (pieces.some(p => /^\+|^0|^233/.test(p)) && digits(pieces.join('')).length >= 9) text = text.replace(/\+?\d{3,}/g, out('number'))
  // The start of one alone, or a long run of digits and nothing else: the rest comes in the next message
  if (/^[\s().+-]*(?:\d[\s().+-]*){3,}$/.test(text) && digits(text.replace(WHEN, '')).length >= 3 && (/^\D*0/.test(text) || digits(text).length >= 5 || text.startsWith('+'))) text = out('number')()
  // One after another is said once; and never more than the database takes
  text = text.replace(/(\[(?:number|email|link) left out\])(?:[\s,.;:]*\1)+/g, '$1').slice(0, 1000)
  return { text, left: [...left] }
}
