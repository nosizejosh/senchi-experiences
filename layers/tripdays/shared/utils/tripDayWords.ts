/** What trip days' messages say (#1112, D474). Pure, unit-tested. A partner and the team never read a guest's name or number here */
import { SURPRISE_PARTNER_NOTE, answerBy, shortDay, unitsText } from '../../../booking/shared/utils/partnerPortal'
import { bookingSuffix } from '../../../messaging/shared/utils/guestMessages'
import { tapPayload } from '../../../messaging/shared/utils/partnerMessages'
import { template } from '../../../messaging/shared/utils/templates'
import { brandLead, brandSignOff, type BrandNames } from '../../../themes/shared/utils/siteBrand'
import type { WhatsAppTemplate } from '../../../../server/utils/whatsapp'
import { dutyTap } from './dutyOrder'

export interface ChaseWords { lineId: string, code: string, label: string, onDate: string, startTime: string, units: number | null, unitLabel: string | null, surprise: boolean, brand: BrandNames }
export interface Message { template: WhatsAppTemplate, sms: string, subject: string, text: string }

/** Inside a template's sentence, which ends it with its own full stop */
const people = (s: { units: number | null, unitLabel: string | null, surprise: boolean }) => `${unitsText(s.units, s.unitLabel)}${s.surprise ? `. ${SURPRISE_PARTNER_NOTE.replace(/\.$/, '')}` : ''}`
const when = (s: { onDate: string, startTime: string }) => `${shortDay(s.onDate)}${s.startTime ? `, ${s.startTime.slice(0, 5)}` : ''}`

/** A partner that hasn't said yes or no yet, asked again */
export function chaseMessage(s: ChaseWords & { slug: string, base: string, dueAt: Date | string }, now: Date): Message {
  const by = answerBy(s.dueAt, now)
  const units = unitsText(s.units, s.unitLabel)
  const link = `${s.base}/admin/${s.slug}/partner`
  const surprise = s.surprise ? ' SURPRISE: don\'t contact the person it\'s for.' : ''
  return {
    template: template('partner_chase', [s.label, when(s), people(s), by, s.code], { link: `${s.slug}/partner`, replies: [tapPayload({ kind: 'yes', lineId: s.lineId }), tapPayload({ kind: 'no', lineId: s.lineId })] }),
    sms: `${brandLead(s.brand)}: we still need your yes or no by ${by}. ${s.label}, ${when(s)}, ${units}.${surprise} ${s.code}. ${link}`,
    subject: `Still to answer by ${by}: ${s.label}, ${when(s)} (${s.code})`,
    text: [`We still need your yes or no for ${s.label}, ${when(s)}, ${units}.`, ...(s.surprise ? [SURPRISE_PARTNER_NOTE] : []), `Please answer by ${by}, Ghana time: no answer by then counts as no, and the guest is refunded.`, '', link].join('\n')
  }
}

/** Whoever runs a pick-up, asked who is driving */
export function driverAskMessage(s: ChaseWords & { slug: string, base: string, by: string }): Message {
  const units = unitsText(s.units, s.unitLabel)
  const link = `${s.base}/admin/${s.slug}/partner/drivers`
  const surprise = s.surprise ? ' SURPRISE: don\'t contact the person it\'s for.' : ''
  return {
    template: template('driver_ask', [s.label, when(s), people(s), s.by, s.code], { link: `${s.slug}/partner/drivers` }),
    sms: `${brandLead(s.brand)}: who is driving? Send the driver's name, phone and car by ${s.by}. ${s.label}, ${when(s)}.${surprise} ${s.code}. ${link}`,
    subject: `Who is driving? ${s.label}, ${when(s)} (${s.code})`,
    text: [`${s.label}, ${when(s)}, ${units}, needs its driver.`, ...(s.surprise ? [SURPRISE_PARTNER_NOTE] : []), `Please add the driver's name, phone number and car by ${s.by}, Ghana time, so the guest knows who is coming.`, '', link].join('\n')
  }
}

/** The same two, for the host's own people when the partner has no login: they ring */
export function staffRingMessage(s: ChaseWords & { hostSlug: string, base: string, partner: string, what: 'answer' | 'driver', by: string }): { subject: string, text: string } {
  const need = s.what === 'answer' ? 'a yes or a no' : 'the driver\'s name, phone number and car'
  return {
    subject: `Ring ${s.partner} by ${s.by}: ${s.label}, ${when(s)} (${s.code})`,
    text: [`${s.partner} hasn't given us ${need} for ${s.label}, ${when(s)}, and has no login of its own.`, `Please ring them and record it by ${s.by}, Ghana time.`, '', s.what === 'driver' ? `${s.base}/admin/${s.hostSlug}/partner/drivers` : `${s.base}/admin/${s.hostSlug}/bookings/${s.code}`].join('\n')
  }
}

/** The host, the evening before, when a partner hasn't said which car is coming (#1123) */
export function hostNoCarMessage(s: ChaseWords & { hostSlug: string, base: string, partner: string, phone: string | null }): { subject: string, text: string } {
  return {
    subject: `No car yet: ${s.label}, ${when(s)} (${s.code})`,
    text: [`${s.partner} hasn't chosen the car for ${s.label}, ${when(s)}, ${unitsText(s.units, s.unitLabel)}. We have reminded them.`, `Please ring them${s.phone ? ` on ${s.phone}` : ''}, or send a car of your own.`, ...(s.surprise ? [SURPRISE_PARTNER_NOTE] : []), '', `${s.base}/admin/${s.hostSlug}/partner/drivers`].join('\n')
  }
}

export interface DriverWords { name: string, phone: string, car: string }
/** The guest's driver: by message on the morning, or the evening before an early start */
export function driverMessage(s: { code: string, link: string, onDate: string, pickup: string, driver: DriverWords, brand: BrandNames }): Message {
  const { name, phone, car } = s.driver
  return {
    template: template('driver_details', [shortDay(s.onDate), name, phone, car, s.pickup, s.code], { link: bookingSuffix(s.link) }),
    sms: `${brandLead(s.brand)}: your driver on ${shortDay(s.onDate)} is ${name}, ${phone}, in ${car}. Pick-up ${s.pickup}. ${s.code}. ${s.link}`,
    subject: `Your driver on ${shortDay(s.onDate)}: ${name} (${s.code})`,
    text: [`Your driver on ${shortDay(s.onDate)} is ${name}.`, `Phone: ${phone}`, `Car: ${car}`, `Pick-up: ${s.pickup}`, '', `Your booking: ${s.link}`, '', brandSignOff(s.brand, null)].join('\n')
  }
}

/** News in the words of whoever is on duty, read before it went (#1113) */
export function newsMessage(s: { code: string, link: string, words: string, brand: BrandNames }): Message {
  const words = /[.!?]$/.test(s.words) ? s.words : `${s.words}.`
  return {
    template: template('trip_news', [s.code, words], { link: bookingSuffix(s.link) }),
    sms: `${brandLead(s.brand)}: ${words} ${s.code}. ${s.link}`,
    subject: `News about your trip (${s.code})`,
    text: [words, '', `Your booking: ${s.link}`, '', brandSignOff(s.brand, null)].join('\n')
  }
}

/** Whoever is on duty */
export function dutyMessage(s: { id: string, title: string, what: string, minutes: number, base: string, brand: BrandNames }): Message {
  const path = `82brands/trip-days?call=${s.id}`
  const link = `${s.base}/admin/${path}`
  return {
    template: template('duty_page', [s.title, s.what, String(s.minutes)], { link: path, replies: [dutyTap(s.id)] }),
    sms: `${brandLead(s.brand)} duty: ${s.title}. ${s.what} Tap I've got it within ${s.minutes} minutes: ${link}`,
    subject: `On duty: ${s.title}`,
    text: [`${s.title}.`, s.what, '', `Tap I've got it within ${s.minutes} minutes, or the next person is called: ${link}`].join('\n')
  }
}
