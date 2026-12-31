/**
 * The standard partner agreement, by version (#1105, D505). Once a version
 * is on a site it is never edited: new words are a new version beside it,
 * and AGREEMENT_NOW names the one new links get. The unit test holds each
 * one's fingerprint. What a partner signed is kept whole on its own row, so
 * a mistake here never changes it.
 *
 * Version 1 is the one-page agreement partners sign on paper (its link is in
 * D505), with 82Brands as the party (D24). A DRAFT until the lawyer has read
 * it.
 */
export interface AgreementText { /** Draft words: said on the page, and why signing stays off on the live site */ draft: boolean, title: string, intro: string, clauses: Array<{ title: string, lines: string[] }>, sign: string }

export const AGREEMENT_TEXTS: Record<string, AgreementText> = {
  1: {
    draft: true,
    title: 'Partner agreement',
    intro: 'This is between {seller} ("we"), which runs {site}, and {party} ("you").',
    clauses: [
      { title: 'What we sell', lines: ['We may sell what is in the schedule below to our guests. We may show your name, your logo, your photos and a description of it.', 'We set the price guests pay, and we take their payment.'] },
      { title: 'Your price', lines: ['We pay you the price in the schedule for each booking you confirm.', 'You keep that price until 31 July 2027. After that you can change it with 60 days\' written notice. A booking already confirmed keeps its price.', 'You don\'t offer guests we send you a price of your own for the same thing.'] },
      { title: 'Bookings', lines: ['We ask you for each booking by message, with its reference, the date, the time, how many people and anything they need.', 'Between 7am and 8pm you say yes or no within 4 hours. For anything we ask later, you answer by 10am the next day.', 'If the schedule says it is booked at once, we may sell those places without asking. We tell you within 1 hour.', 'We both check the booking again 24 hours before.'] },
      { title: 'When we pay you', lines: ['Within 7 days after the service, by mobile money or to your bank. You get a statement every month.', 'You never charge a guest for anything they have paid us for.'] },
      { title: 'If the guest cancels', lines: ['14 days or more before: we pay you nothing.', '7 to 13 days before: we pay you half your price.', 'Less than 7 days before, or if they don\'t come: we pay you all of it.'] },
      { title: 'If you cancel', lines: ['We give the guest all their money back. You owe us nothing more if you tell us at once and offer another date.', 'If you cancel less than 48 hours before, for a reason you could control, you pay what it costs us above your price to replace it.', 'Bad weather, or anything unsafe, costs neither of us. When you say it isn\'t safe, that is final.'] },
      { title: 'Safety', lines: ['Your papers in the schedule are in date, and we have copies before the first booking.', 'On the water: a life jacket for each person, never more people than your licence allows, a talk about safety before you leave, a first-aid kit, a charged phone, and no alcohol for whoever is in charge.', 'You tell us about any accident within 2 hours. We may stop selling while we look into it.'] },
      { title: 'Quality', lines: ['We try it before we sell it.', 'If a guest complains, you answer us within 24 hours.'] },
      { title: 'Guests\' details', lines: ['We give you only what you need: a name, how many people and a number to ring.', 'You use it for that booking only, never to sell to them, and you delete it within 30 days, as the Data Protection Act, 2012 (Act 843) asks of us both.'] },
      { title: 'Who is responsible', lines: ['Each of us is responsible for our own staff, vehicles, equipment, taxes and licences.', 'This doesn\'t make us partners in one business, and nobody works for the other.'] },
      { title: 'How long it lasts', lines: ['12 months from the day we both sign, and then a year at a time.', 'Either of us can end it with 30 days\' written notice. Bookings already confirmed still go ahead.'] },
      { title: 'Signing', lines: ['We both agree to sign this on a phone or a computer. It counts from the day {seller} signs, after you.'] }
    ],
    sign: 'I have read this agreement and its schedule. I can sign for {party}, and I agree to it.'
  }
}
/** The one new links get */
export const AGREEMENT_NOW = '1'
