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
export interface AgreementText { /** Draft words: said on the page, and the live site neither opens nor signs one (`signingOpen()`). Taken off in the pull request that brings the lawyer's yes to this version */ draft: boolean, /** What the words say in numbers: we don't sign for a partner whose agreement in Catalogue says otherwise */ terms: { scale: Array<{ minDaysBefore: number, partnerKeepsPercent: number }>, ratesFixedUntil: string, guestDataDays: number }, title: string, intro: string, clauses: Array<{ title: string, lines: string[] }>, sign: string }

export const AGREEMENT_TEXTS: Record<string, AgreementText> = {
  1: {
    draft: true,
    terms: { scale: [{ minDaysBefore: 14, partnerKeepsPercent: 0 }, { minDaysBefore: 7, partnerKeepsPercent: 50 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }], ratesFixedUntil: '2027-07-31', guestDataDays: 30 },
    title: 'Partner agreement',
    intro: 'This is between {seller} ("we"), which runs {site}, and {party} ("you").',
    clauses: [
      { title: 'What we sell', lines: ['We may sell what is in the schedule below to our guests. We may show your name, your logo, your photos and a description of it.', 'We set the price guests pay, and we take their payment.'] },
      { title: 'Your price', lines: ['We pay you the price in the schedule for each booking you confirm.', 'You keep that price until 31 July 2027. After that you can change it with 60 days\' written notice. A booking already confirmed keeps its price.', 'You don\'t offer guests we send you a price of your own for the same thing.'] },
      { title: 'Bookings', lines: ['We ask you for each booking by message, with its reference, the date, the time, how many people and anything they need.', 'Each message says by when to answer yes or no. In the day that is 4 hours, unless you and we agree on others. For anything we ask late in the day or at night, it is the next morning.', 'If the schedule says it is booked at once, we may sell those places without asking. We tell you within 1 hour.', 'We both check the booking again 24 hours before.'] },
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

/** The whole text with the names in it, as it is read and kept */
export function agreementBody(version: string, names: { seller: string, site: string, party: string }): string {
  const t = AGREEMENT_TEXTS[version]!
  const fill = (s: string) => s.replace(/\{(seller|site|party)\}/g, (_, k: keyof typeof names) => names[k])
  return [t.title, fill(t.intro), ...t.clauses.map((c, i) => [`${i + 1}. ${c.title}`, ...c.lines.map(fill)].join('\n')), fill(t.sign)].join('\n\n')
}

/** What the partner's agreement in Catalogue says that these words don't: guests, payouts and reminders go by that one */
export function termsApart(version: string, deal: { cancellationScale: AgreementText['terms']['scale'], ratesFixedUntil: string | null, guestDataDays: number }): string[] {
  const t = AGREEMENT_TEXTS[version]!.terms
  const flat = (x: typeof t.scale) => JSON.stringify([...x].sort((a, b) => b.minDaysBefore - a.minDaysBefore).map(l => [l.minDaysBefore, l.partnerKeepsPercent]))
  return [
    ...(flat(deal.cancellationScale) !== flat(t.scale) ? ['what they keep when a guest cancels'] : []),
    ...(deal.ratesFixedUntil && deal.ratesFixedUntil !== t.ratesFixedUntil ? ['until when the price holds'] : []),
    ...(deal.guestDataDays !== t.guestDataDays ? ['how long they keep guests\' details'] : [])
  ]
}
