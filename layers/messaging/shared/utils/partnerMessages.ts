/**
 * What partners are told by WhatsApp and what their taps mean (#43, #507,
 * D301). Pure and unit-tested. The stop, day, numbers, what they're paid and
 * the booking code: never the guest's name or number (D169).
 */
import { cedis, ghs } from '../../../booking/shared/utils/receipt'
import { PARTNER_REASONS, SURPRISE_PARTNER_NOTE, answerBy, isPartnerReason, shortDay, unitsText, type PartnerReason } from '../../../booking/shared/utils/partnerPortal'
import type { WhatsAppReply, WhatsAppTemplate } from '../../../../server/utils/whatsapp'
import { template } from './templates'

export interface PartnerStopWords {
  lineId: string
  code: string
  label: string
  onDate: string
  startTime: string
  units: number | null
  unitLabel: string | null
  toPartnerPesewas: number | null
  surprise: boolean
  /** The partner's address in the back office */
  slug: string
}

const when = (s: PartnerStopWords) => `${shortDay(s.onDate)}${s.startTime ? `, ${s.startTime.slice(0, 5)}` : ''}`
const paid = (s: PartnerStopWords) => `${s.toPartnerPesewas != null ? `You're paid ${cedis(s.toPartnerPesewas)}.` : 'Your rate for this is still to be confirmed.'}${s.surprise ? ` ${SURPRISE_PARTNER_NOTE}` : ''}`
const link = (s: PartnerStopWords) => `${s.slug}/partner`

/* ---- the buttons ---- */

export type PartnerTap =
  | { kind: 'yes' | 'no' | 'keep', lineId: string }
  | { kind: 'reason' | 'confirm', lineId: string, reason: PartnerReason }

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
export const tapPayload = (t: PartnerTap) => `ask:${t.kind}:${t.lineId}${'reason' in t ? `:${t.reason}` : ''}`

/** What a tapped button means; null for anything else (a typed word is never an answer) */
export function readTap(payload: string | null | undefined): PartnerTap | null {
  const m = new RegExp(`^ask:(yes|no|keep|reason|confirm):(${UUID})(?::([a-z_]+))?$`).exec(payload ?? '')
  if (!m) return null
  const kind = m[1] as PartnerTap['kind']
  if (kind === 'reason' || kind === 'confirm') return isPartnerReason(m[3]) ? { kind, lineId: m[2]!, reason: m[3] } : null
  return m[3] ? null : { kind, lineId: m[2]! }
}

/* ---- what goes out ---- */

export const askTemplate = (s: PartnerStopWords, dueAt: Date | string, now: Date): WhatsAppTemplate =>
  template('partner_ask', [s.label, when(s), unitsText(s.units, s.unitLabel), paid(s), answerBy(dueAt, now), s.code], { link: link(s), replies: [tapPayload({ kind: 'yes', lineId: s.lineId }), tapPayload({ kind: 'no', lineId: s.lineId })] })

export type PartnerNoticeKind = 'partner_booking' | 'partner_reconfirm' | 'partner_cancelled'

export function partnerNotice(kind: PartnerNoticeKind, s: PartnerStopWords, o: { appName: string, support: string, base: string }): { template: WhatsAppTemplate, sms: string } {
  const units = unitsText(s.units, s.unitLabel)
  const toYou = s.toPartnerPesewas != null ? `, ${ghs(s.toPartnerPesewas)} to you` : ''
  const surprise = s.surprise ? ' SURPRISE: don\'t contact the person it\'s for.' : ''
  const tail = `${s.code}. ${o.base}/admin/${link(s)}`
  const app = o.appName.slice(0, 30)
  if (kind === 'partner_booking') {
    return { template: template(kind, [s.label, when(s), units, paid(s), s.code], { link: link(s) }), sms: `${app}: new booking, confirmed.${surprise} ${s.label}, ${when(s)}, ${units}${toYou}. ${tail}` }
  }
  if (kind === 'partner_reconfirm') {
    return { template: template(kind, [s.label, when(s), units, paid(s), s.code, o.support], { link: link(s) }), sms: `${app}: coming up, ${s.label}, ${when(s)}, ${units}${toYou}.${surprise} A problem? Tell us now on ${o.support}. ${tail}` }
  }
  return { template: template(kind, [s.label, when(s), s.code], { link: link(s) }), sms: `${app}: CANCELLED ${s.label}, ${when(s)}. The guests won't come. ${tail}` }
}

/* ---- the conversation after a tap ---- */

const text = (t: string): WhatsAppReply => ({ type: 'text', text: t })

export const saidYes = (s: PartnerStopWords) => text(`Thank you. ${s.label} on ${when(s)} is yours: ${unitsText(s.units, s.unitLabel)}, booking ${s.code}. ${paid(s)}`)

export const askReason = (s: PartnerStopWords): WhatsAppReply => ({
  type: 'list',
  text: `You can't do ${s.label} on ${when(s)} (${s.code})? Tell us why. Nothing is cancelled yet.`,
  button: 'Choose why',
  rows: (Object.entries(PARTNER_REASONS) as Array<[PartnerReason, string]>).map(([reason, title]) => ({ id: tapPayload({ kind: 'reason', lineId: s.lineId, reason }), title }))
})

export const confirmNo = (s: PartnerStopWords, reason: PartnerReason): WhatsAppReply => ({
  type: 'buttons',
  text: `${PARTNER_REASONS[reason]}. If you say no to ${s.label} on ${when(s)}, the guest's whole booking ${s.code} is cancelled and refunded in full. This can't be undone.`,
  buttons: [{ id: tapPayload({ kind: 'confirm', lineId: s.lineId, reason }), title: 'Say no' }, { id: tapPayload({ kind: 'keep', lineId: s.lineId }), title: 'Go back' }]
})

export const saidNo = (s: PartnerStopWords) => text(`You said no to ${s.label} on ${when(s)}. Booking ${s.code} is cancelled and the guest is being refunded. Thank you for telling us.`)

export const askStillOpen = (s: PartnerStopWords, dueAt: Date | string | null, now: Date): WhatsAppReply => ({
  type: 'buttons',
  text: `Nothing changed. ${s.label} on ${when(s)} (${s.code}) is still waiting for you${dueAt ? `: please answer by ${answerBy(dueAt, now)}, Ghana time` : ''}.`,
  buttons: [{ id: tapPayload({ kind: 'yes', lineId: s.lineId }), title: 'Yes' }, { id: tapPayload({ kind: 'no', lineId: s.lineId }), title: 'No' }]
})

/** An answer that can't be taken (already answered, too late, not paid), in the site's own words */
export const cantAnswer = (why: string, url: string) => text(`${why} Your bookings: ${url}`)
export const answerThere = (url: string) => text(`Please answer on your bookings page: ${url}`)

