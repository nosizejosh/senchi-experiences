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
 * A card number anywhere in the text: digits in groups split by spaces or
 * dashes, where one group, or several groups in a row, make 13 to 19 digits
 * that pass the card check. Groups, not single digits, are joined, so a card
 * typed after a phone number or a date ("024 555 1234 4111 1111 1111 1111")
 * is still found, while long references aren't cut into many chances to
 * pass by luck.
 */
export function hasCardNumber(text: string): boolean {
  for (const run of text.matchAll(/\d+(?:[ -]\d+)*/g)) {
    const groups = run[0].split(/[ -]/)
    for (let i = 0; i < groups.length; i++) {
      let digits = ''
      for (let j = i; j < groups.length; j++) {
        digits += groups[j]
        if (digits.length > 19) break
        if (digits.length >= 13 && luhn(digits)) return true
      }
    }
  }
  return false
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
  if (hasCardNumber(t)) return 'Notes can\'t hold card numbers. Leave the number out.'
  if (/\b(passport|ghana card|voter'?s? id|driver'?s? licen[cs]e)\b[^\n]{0,20}\b[A-Z]{0,3}\d{6,}\b/i.test(t)) return 'Notes can\'t hold Ghana Card or other ID numbers. Leave the number out.'
  return null
}

/** How a note the guest's own words made begins; retention and the guest's copy of their data find it by this */
export const WISHES_START = 'From the guest\'s plan:'

/** Wishes as the one note they become */
export const wishesText = (wishes: string[]) => `${WISHES_START} ${wishes.join('; ')}`

/**
 * A guest's wishes from the planner as one note for the host's staff (#175,
 * D354): "From the guest's plan: A cot, please". One that holds a card or ID
 * number is left out, like any note; null with nothing to say.
 */
export function wishesNote(wishes: string[] | null | undefined): string | null {
  const kept = (wishes ?? []).map(w => w.trim().replace(/\s+/g, ' ')).filter(w => w && !noteProblem(w))
  if (!kept.length) return null
  const note = wishesText(kept)
  // Together they could make a number none holds alone
  return noteProblem(note.slice(0, NOTE_MAX)) ? null : note.slice(0, NOTE_MAX)
}
