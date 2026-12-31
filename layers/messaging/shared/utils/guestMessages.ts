/**
 * What guests are told by WhatsApp (#43, D299, D300), with the text and
 * email that stand in for it. Pure and unit-tested. Amounts, dates and the
 * booking code; never a guest's name or another person's details.
 */
import { cedis, ghanaDate, ghs, type ReceiptInput } from '../../../booking/shared/utils/receipt'
import type { WhatsAppTemplate } from '../../../../server/utils/whatsapp'
import type { BookingMessageInput } from '../../../booking/shared/utils/bookingMessage'
import { template } from './templates'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandLead, brandSignOff } from '../../../themes/shared/utils/siteBrand'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** Sat 13 Feb 2027 */
export const dayWords = (d: string) => `${DAYS[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${ghanaDate(d)}`
export const peopleWords = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
/** The booking link's last part, as the template's button takes it */
export const bookingSuffix = (link: string) => link.slice(link.indexOf('/booking/') + '/booking/'.length)

/* ---- the messages SMS and email already carry ---- */

export function receiptWhatsApp(r: ReceiptInput): WhatsAppTemplate {
  const link = bookingSuffix(r.link)
  if (r.kind === 'refund') return template('refund_receipt', [cedis(r.amountPesewas), r.code, r.reference], { link })
  const left = r.leftPesewas ?? 0
  const rest = r.goingBack
    ? r.goingBack === 'late_payment' ? 'The booking had ended, so this is being refunded in full.' : 'This was more than needed, so it is being refunded in full.'
    : r.totalPesewas == null
      ? 'Your booking page has the details.'
      : `Paid ${cedis(r.towardPesewas)} of ${cedis(r.totalPesewas)}.${left > 0 && r.balanceDueDate ? ` ${cedis(left)} due by ${ghanaDate(r.balanceDueDate)}.` : ''}`
  const team = r.team ? r.team.payer === 'company' ? `Paid by ${r.team.company.slice(0, 40)} for the team. ` : `Your part beyond ${r.team.company.slice(0, 40)}'s allowance. ` : ''
  return template('payment_receipt', [cedis(r.amountPesewas), r.code, r.reference, `${team}${rest}`, r.sellerName.slice(0, 60)], { link })
}

/** A weather message from its text: the same words without the site's name in front and the link at the end */
export function weatherWhatsApp(code: string, sms: string, brand: BrandNames, link: string): WhatsAppTemplate {
  const words = sms.replace(`${brandLead(brand)}: `, '').replace(link, '').trim()
  return template('weather_update', [code, /[.?!]$/.test(words) ? words : `${words}.`], { link: bookingSuffix(link) })
}

/** The guest's quote or booking, when staff send it */
export function staffMessageWhatsApp(m: BookingMessageInput): WhatsAppTemplate {
  const link = bookingSuffix(m.link)
  if (m.kind === 'quote') {
    const inFull = m.depositPesewas != null && m.depositPesewas === m.totalPesewas
    return template('quote_ready', [m.occasion, dayWords(m.date), peopleWords(m.guests), cedis(m.totalPesewas ?? 0), `To book it, pay ${inFull ? 'it in full' : cedis(m.depositPesewas ?? 0)} by ${ghanaDate(m.quoteValidUntil ?? m.date)}.`], { link })
  }
  const left = m.leftPesewas
  return template('booking_details', [m.code, m.occasion, dayWords(m.date), peopleWords(m.guests), left > 0 ? `Still to pay: ${cedis(left)}${m.balanceDueDate ? ` by ${ghanaDate(m.balanceDueDate)}` : ''}.` : 'Paid in full.'], { link })
}

/* ---- the messages that came with WhatsApp (D300) ---- */

export type NoticeKind = 'booking_received' | 'booking_confirmed' | 'booking_cancelled' | 'balance_due' | 'trip_reminder' | 'trip_today' | 'review_request'

export interface GuestNotice {
  kind: NoticeKind
  brand: BrandNames
  code: string
  link: string
  occasion: string
  /** Its slug, for the line beside the name on good news (D420) */
  theme?: string
  /** The trip's first day, YYYY-MM-DD */
  date: string
  guests: number
  /** booking_received: asked for a quote, or paid and waiting for a partner */
  waitingFor?: 'quote' | 'partner'
  /** Where and when the day starts; null when nothing says */
  meet?: { time: string, place: string | null, pickup: boolean, driver?: string | null, phone?: string | null, /** On the day: the way to the gate in words, and its link while it opens (#1307, D485) */ gate?: { words: string, /** Without what to look for, for a text that would be too long */ short: string, link: string | null } | null, /** The driver's own details, when known and switched on (#1289); `line` for the event log */ own?: { name: string, phone: string, car: string, line?: string } | null } | null
  /** balance_due */
  leftPesewas?: number
  balanceDueDate?: string | null
  /** Ghana's date now */
  today: string
}

/** "Meet at 09:45 at the jetty.", "Pick-up at 07:00 with Volta Cabs, +233…", or where to look. `withDriver`: the morning itself, with the driver, or the gate and its link */
export function meetWords(m: GuestNotice['meet'], withDriver = false): string {
  if (!m) return 'The times are on your booking page.'
  if (m.pickup && withDriver && m.own) return `Pick-up at ${m.time}. Your driver is ${m.own.name}, ${m.own.phone}, in ${m.own.car}.`
  if (m.pickup) return `Pick-up at ${m.time}${withDriver && m.driver ? ` with ${m.driver}${m.phone ? `, ${m.phone}` : ''}` : ''}.`
  if (withDriver && m.gate) return `Meet at ${m.time}, ${m.gate.words}${m.gate.link ? ` ${m.gate.link}` : ''}`
  return `Meet at ${m.time}${m.place ? ` at ${m.place}` : ''}.`
}

/** What two parts of a text hold in the plain alphabet: 153 each */
const TWO_PARTS = 306
/** One notice as a template, a text and an email. A review is asked by WhatsApp alone, for a reply or the stars on the booking page */
export function guestNotice(n: GuestNotice): { template: WhatsAppTemplate, subject: string, text: string, sms: string } {
  const link = bookingSuffix(n.link)
  const on = dayWords(n.date)
  const people = peopleWords(n.guests)
  // Only these are good news: a payment to make, a wait or a cancellation signs off with the name alone (D420)
  const goodNews = ['booking_confirmed', 'trip_reminder', 'trip_today'].includes(n.kind) ? n.theme : null
  const mail = (subject: string, lines: string[]) => ({ subject, text: [...lines, '', `Your booking: ${n.link}`, '', brandSignOff(n.brand, goodNews)].join('\n') })
  const sms = (words: string) => `${brandLead(n.brand)}: ${words} ${n.link}`
  switch (n.kind) {
    case 'booking_received': {
      const status = n.waitingFor === 'quote' ? 'Your host is putting a price together for you.' : 'Your payment is in, and a partner is confirming your day; if they can\'t, you\'re refunded in full.'
      return {
        template: template('booking_received', [n.code, n.occasion, on, people, status], { link }),
        ...mail(`We have your booking ${n.code}`, [`We have your booking ${n.code}: ${n.occasion} on ${on}, for ${people}.`, status]),
        sms: sms(`we have your booking ${n.code} for ${ghanaDate(n.date)}. ${n.waitingFor === 'quote' ? 'Your host is pricing it.' : 'A partner is confirming your day.'}`)
      }
    }
    case 'booking_confirmed': {
      const meet = meetWords(n.meet)
      return {
        template: template('booking_confirmed', [n.occasion, on, people, meet, n.code], { link }),
        ...mail(`You're booked: ${n.occasion}, ${on}`, [`You're booked: ${n.occasion} on ${on}, for ${people}.`, meet, `Booking ${n.code}.`]),
        sms: sms(`you're booked, ${ghanaDate(n.date)}. ${meet} ${n.code}.`)
      }
    }
    case 'booking_cancelled':
      return {
        template: template('booking_cancelled', [n.code, n.occasion, on], { link }),
        ...mail(`Your booking ${n.code} can't go ahead`, [`I'm sorry: your booking ${n.code}, ${n.occasion} on ${on}, can't go ahead, because a partner couldn't confirm it.`, 'Everything you paid is being refunded. You can plan another day whenever you like.']),
        sms: sms(`sorry, ${n.code} on ${ghanaDate(n.date)} can't go ahead: a partner couldn't confirm it. You're refunded in full.`)
      }
    case 'balance_due': {
      const left = n.leftPesewas ?? 0
      const by = !n.balanceDueDate || n.balanceDueDate === n.today ? 'today' : `by ${dayWords(n.balanceDueDate)}`
      return {
        template: template('balance_due', [n.code, cedis(left), by], { link }),
        ...mail(`${cedis(left)} left to pay ${by} (${n.code})`, [`The rest of your booking ${n.code}, ${cedis(left)}, is due ${by}.`, 'Pay it on your booking page, by mobile money or card, to keep your day.']),
        sms: sms(`${ghs(left)} left to pay ${by} for ${n.code}.`)
      }
    }
    case 'trip_reminder': {
      const meet = meetWords(n.meet)
      return {
        template: template('trip_reminder', [n.occasion, on, meet, n.code], { link }),
        ...mail(`${n.occasion} is on ${on}`, [`Your trip is coming up: ${n.occasion} on ${on}.`, meet, `Booking ${n.code}. Its page has the plan, directions and the weather.`]),
        sms: sms(`your trip is on ${ghanaDate(n.date)}. ${meet} ${n.code}.`)
      }
    }
    case 'trip_today': {
      const meet = meetWords(n.meet, true)
      const text = sms(`today is the day. ${meet} ${n.code}.`)
      return {
        template: template('trip_today', [n.occasion, meet, n.code], { link }),
        ...mail(`Today: ${n.occasion}`, [`Today is the day: ${n.occasion}.`, meet, `Booking ${n.code}. Follow the day on its page.`]),
        // Two parts of a text at most (D485): past it, what to look for stays on the gate's page
        sms: n.meet?.gate && text.length > TWO_PARTS ? sms(`today is the day. ${meetWords({ ...n.meet, gate: { ...n.meet.gate, words: n.meet.gate.short } }, true)} ${n.code}.`) : text
      }
    }
    default:
      return { template: template('review_request', [on], { link }), subject: '', text: '', sms: '' }
  }
}
