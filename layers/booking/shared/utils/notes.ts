/**
 * Staff notes on a booking (#379, D147): what a note may not hold. Pure and
 * unit-tested (tests/unit/booking/notes.test.ts); the notes route refuses a
 * note this finds a problem with, and the page checks it before sending.
 */

export const NOTE_MAX = 1000

/** Luhn's check, as card numbers carry it */
function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
  }
  return sum % 10 === 0
}

/**
 * Why a note can't be saved, in staff words, or null. Refuses an empty or
 * over-long note, a card number (13 to 19 digits, with spaces or dashes,
 * passing the card check) and a Ghana Card number (GHA-123456789-0). Phone
 * numbers are allowed: the booking already holds the guest's.
 */
export function noteProblem(text: string): string | null {
  const t = text.trim()
  if (!t) return 'Write the note first.'
  if (t.length > NOTE_MAX) return `Keep a note under ${NOTE_MAX} characters.`
  if (/\bGHA[-\s]?\d{9}[-\s]?\d\b/i.test(t)) return 'Notes can\'t hold Ghana Card or other ID numbers. Leave the number out.'
  for (const m of t.matchAll(/(?:\d[ -]?){13,19}/g)) {
    const digits = m[0].replace(/\D/g, '')
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) return 'Notes can\'t hold card numbers. Leave the number out.'
  }
  if (/\b(passport|ghana card|voter'?s? id|driver'?s? licen[cs]e)\b[^\n]{0,20}\b[A-Z]{0,3}\d{6,}\b/i.test(t)) return 'Notes can\'t hold Ghana Card or other ID numbers. Leave the number out.'
  return null
}
