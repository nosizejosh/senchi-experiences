/**
 * A product's questions (#50, D96): every answer comes from the product's
 * own facts, a missing fact leaves its question out, and stays ask stay
 * questions.
 */
import { describe, expect, it } from 'vitest'
import { productFaqs, type FaqFacts } from '../../../layers/catalogue/shared/utils/productFaqs'

const cruise: FaqFacts = {
  kind: 'experience',
  partnerName: 'Dodi World',
  guestPricePesewas: 41100,
  priceBasis: 'per_person',
  durationMinutes: 150,
  minGuests: 1,
  maxGuests: 40,
  noticeHours: 24,
  included: ['Life jackets', 'Lunch', 'A guide'],
  excluded: ['Drinks'],
  meetingPoint: 'Dodi jetty, Akosombo',
  bookingMode: 'instant',
  ownTerms: null,
  schedule: { rules: [{ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['10:00'] }] }
}

describe('productFaqs', () => {
  it('answers from the cruise\'s facts, in order', () => {
    expect(productFaqs(cruise, '82Brands, Accra')).toEqual([
      { q: 'How much is it?', a: 'GH₵411 a person, paid on Paystack by mobile money or card.' },
      { q: 'When does it run?', a: 'Every day at 10:00.' },
      { q: 'How long does it take?', a: 'About 2 hours 30 minutes.' },
      { q: 'Where do we meet?', a: 'Dodi jetty, Akosombo.' },
      { q: 'What\'s included?', a: 'Life jackets. Lunch. A guide.' },
      { q: 'What isn\'t included?', a: 'Drinks.' },
      { q: 'How many people can come?', a: '1 to 40 people.' },
      { q: 'How far ahead do I need to book?', a: 'At least 24 hours ahead.' },
      { q: 'Is it confirmed straight away?', a: 'Yes: it\'s booked as soon as you pay.' },
      { q: 'Can I cancel?', a: 'Cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days. Your occasion\'s terms may differ; the Book screen shows yours.' },
      { q: 'Who runs it?', a: 'Dodi World runs it. It\'s sold by 82Brands, Accra.' }
    ])
  })
  it('leaves out what isn\'t known', () => {
    const qs = productFaqs({ ...cruise, guestPricePesewas: null, durationMinutes: null, meetingPoint: null, included: [], excluded: [], noticeHours: null, schedule: null }, 'S').map(f => f.q)
    expect(qs).toEqual(['How many people can come?', 'Is it confirmed straight away?', 'Can I cancel?', 'Who runs it?'])
  })
  it('uses the product\'s own terms when it has them', () => {
    const own = productFaqs({ ...cruise, ownTerms: [{ minDaysBefore: 3, refundPercent: 50 }, { minDaysBefore: 0, refundPercent: 0 }] }, 'S').find(f => f.q === 'Can I cancel?')
    expect(own?.a).toBe('Cancel 3 or more days before for half, and no refund within 3 days.')
  })
  it('says who confirms an on-request product, and that a no is a full refund (D80)', () => {
    expect(productFaqs({ ...cruise, bookingMode: 'on_request' }, 'S').find(f => f.q === 'Is it confirmed straight away?')?.a)
      .toBe('Dodi World confirms it after you pay. If they can\'t, you get all your money back.')
  })
  it('asks stay questions for a stay', () => {
    const qs = productFaqs({ ...cruise, kind: 'stay_night', priceBasis: 'night', maxGuests: 2, minNights: 2, meetingPoint: 'Senchi, on the Accra–Akosombo road' }, 'S')
    expect(qs.map(f => f.q)).toEqual(['How much is it?', 'Where is it?', 'What\'s included?', 'What isn\'t included?', 'How many people does it sleep?', 'How many nights do we need to stay?', 'Is it confirmed straight away?', 'Can I cancel?', 'Who runs it?'])
    expect(qs[0]!.a).toBe('GH₵411 a night, paid on Paystack by mobile money or card.')
    expect(qs[4]!.a).toBe('Up to 2 people.')
  })
})
