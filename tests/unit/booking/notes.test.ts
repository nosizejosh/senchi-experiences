import { describe, expect, it } from 'vitest'
import { noteProblem, NOTE_MAX, wishesNote } from '../../../layers/booking/shared/utils/notes'

describe('what a staff note may hold (#379, D147)', () => {
  it('takes ordinary notes, phone numbers and amounts', () => {
    expect(noteProblem('Guest asked for a vegetarian lunch; driver to call 024 555 1234 on arrival.')).toBeNull()
    expect(noteProblem('Paid GH₵1,200 by MoMo, ref 4512398765.')).toBeNull()
    expect(noteProblem('Booking SNCH-7KQ2MD moved to 14 Jan.')).toBeNull()
  })
  it('refuses card numbers in any spacing', () => {
    for (const n of ['4111 1111 1111 1111', '4111-1111-1111-1111', '4111111111111111', '5500 0000 0000 0004']) {
      expect(noteProblem(`Card ${n} for the deposit`)).toMatch(/card numbers/)
    }
  })
  it('finds a card typed straight after a phone number or a date', () => {
    expect(noteProblem('Call 024 555 1234 4111 1111 1111 1111')).toMatch(/card numbers/)
    expect(noteProblem('Paid 2026-12-15 4111-1111-1111-1111')).toMatch(/card numbers/)
  })
  it('lets through a long number that fails the card check', () => {
    expect(noteProblem('Paystack ref 1234567890123456')).toBeNull()
  })
  it('refuses Ghana Card and other ID numbers', () => {
    expect(noteProblem('Ghana Card GHA-123456789-0 seen at check-in')).toMatch(/ID numbers/)
    expect(noteProblem('ID gha 1234567890')).toMatch(/ID numbers/)
    expect(noteProblem('Passport number G1234567')).toMatch(/ID numbers/)
  })
  it('refuses empty and over-long notes', () => {
    expect(noteProblem('   ')).toMatch(/Write the note/)
    expect(noteProblem('x'.repeat(NOTE_MAX + 1))).toMatch(/under 1000/)
  })
})

describe('wishesNote (#175, D354)', () => {
  it('is one note in the guest\'s words, and nothing without any', () => {
    expect(wishesNote(['Travelling with 2 children', ' A cot,  please ', '15:00 A nap'])).toBe('From the guest\'s plan: Travelling with 2 children; A cot, please; 15:00 A nap')
    expect(wishesNote([])).toBeNull()
    expect(wishesNote(undefined)).toBeNull()
  })
  it('leaves out a card or ID number, alone or put together, and keeps to a note\'s length', () => {
    expect(wishesNote(['A cot', 'card 4111 1111 1111 1111'])).toBe('From the guest\'s plan: A cot')
    expect(wishesNote(Array.from({ length: 10 }, () => 'x'.repeat(200)))!.length).toBe(1000)
  })
})
