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
/**
 * A message with numbers, emails, links and handles taken out. It catches
 * what people write, spelled-out numbers and "ama at gmail dot com" too, and
 * three digits sent alone, as a number is split over messages. Someone set
 * on it will find a way: blocking and reporting are the real protection.
 */
export function cleanChat(raw: unknown): { text: string, left: LeftOut[] } {
  const left = new Set<LeftOut>()
  const out = (l: LeftOut) => () => {
    left.add(l)
    return `[${l} left out]`
  }
  let text = typeof raw === 'string' ? raw.normalize('NFKC').replace(/[\u200B-\u200F\u2060\uFEFF]/g, '').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : ''
  text = text
    .replace(/[\w.%+-]+\s?@\s?[\w-]+(?:\s?\.\s?[a-z]{2,})+/gi, out('email'))
    .replace(/\b[\w.%+-]+\s*(?:\(at\)|\[at\]|\bat\b)\s*(?:gmail|yahoo|hotmail|outlook|icloud|live|proton(?:mail)?)\b(?:\s*(?:\.|dot|\(dot\))\s*(?:com|co|uk|me))*/gi, out('email'))
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, out('link'))
    .replace(/\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|me|gh|uk|app|link|ly|info|biz|africa|chat|gg|tv)\b(?:\/\S*)?/gi, out('link'))
    .replace(/(^|[\s:,(])@[\w.]{2,}/g, (_m, before: string) => `${before}${out('link')()}`)
    // Seven digits or more, however they are spaced
    .replace(/(?:\+|\b)?\(?\d(?:[\s().,/*_-]{0,3}\d){6,}/g, out('number'))
    .replace(new RegExp(`\\b${DIGIT}(?:[\\s,.-]+${DIGIT}){5,}\\b`, 'gi'), out('number'))
  if (/^[\s().+-]*(?:\d[\s().+-]*){3,}$/.test(text)) text = out('number')()
  // One after another is said once; and never more than the database takes
  text = text.replace(/(\[(?:number|email|link) left out\])(?:[\s,.;:]*\1)+/g, '$1').slice(0, 1000)
  return { text, left: [...left] }
}
