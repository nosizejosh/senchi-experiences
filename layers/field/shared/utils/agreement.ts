/**
 * The partner agreement as it is read, ticked, signed and printed (#1105,
 * D505, D506). Pure, so the tests run it. docs/code/91-scout-pay-and-signing.md
 */
import { formatCedis, priceBasisLabel } from '../../../catalogue/shared/utils/money'
import type { AgreementRules } from './agreementRules'
import { noticeWords, PACK_KINDS, PACK_MODES, packDayWords, type PackFields } from './packs'

export type AgreementStatus = 'open' | 'signed' | 'countersigned' | 'void'
export interface AgreementLine { key: string, label: string, text: string }
export type AgreementVoidWhy = 'replaced' | 'changed' | 'office' | 'cleared'
export const AGREEMENT_VOID_WORDS: Record<AgreementVoidWhy, string> = { replaced: 'A new link was made', changed: 'What it was made from changed', office: 'We ended it', cleared: 'The business asked to be cleared' }

/** The live site needs three: the switch, the lawyer's yes, and words that aren't a draft, so a yes to one version opens no other. Staging and a laptop follow the switch */
export const signingOpen = (r: Pick<AgreementRules, 'signing' | 'lawyer'>, live: boolean, draft: boolean) => r.signing === 'on' && (!live || (r.lawyer === 'yes' && !draft))

/** A name as somebody types it: at least two letters, and nothing but what names have */
export function signerName(v: unknown): string | null {
  const name = typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : ''
  return name.length <= 100 && (name.match(/\p{L}/gu)?.length ?? 0) >= 2 && /^[\p{L}\p{M} .,'’-]+$/u.test(name) ? name : null
}

/** A price as the schedule has it */
const paidWords = (pesewas: number, basis: string) => `We pay you ${formatCedis(pesewas)} ${priceBasisLabel(basis)}`

/** What they agree to sell and on what terms, a line for each thing: from the pack, so the scout types none of it */
export function agreementSchedule(p: PackFields, papers: boolean): AgreementLine[] {
  const line = (key: string, label: string, text: string | null | undefined): AgreementLine[] => text?.trim() ? [{ key, label, text: text.replace(/\s+/g, ' ').trim() }] : []
  return [
    ...line('sell', 'What we sell for you', p.kind ? PACK_KINDS[p.kind] : null),
    ...p.rates.flatMap((r, i) => line(`rate-${i + 1}`, r.label, paidWords(r.pesewas, r.basis))),
    ...line('included', 'What is in the price', p.included.join(', ')),
    ...line('days', 'When', p.days.length && p.places ? `${packDayWords(p.days)}. ${p.places} ${p.places === 1 ? 'place' : 'places'} each time` : null),
    ...line('booking', 'How it is booked', p.bookingMode ? `${PACK_MODES[p.bookingMode].label}. We ask at least ${p.noticeHours ? `${noticeWords(p.noticeHours)} before` : 'the same day'}` : null),
    ...line('meeting', 'Where guests meet you', p.meetingNote || (p.meeting ? `${p.meeting.lat.toFixed(5)}, ${p.meeting.lng.toFixed(5)}` : null)),
    ...line('papers', 'Your papers', papers ? 'Your licence and your insurance, in date. We hold copies before the first booking' : null)
  ]
}

/** What the fingerprint is taken of, the same however the database hands the row back */
export const agreementHashInput = (a: { version: string, party: string, body: string, schedule: AgreementLine[] }) => JSON.stringify([a.version, a.party, a.body, a.schedule.map(l => [l.key, l.label, l.text])])
export const sameSchedule = (a: AgreementLine[], b: AgreementLine[]) => JSON.stringify(a.map(l => [l.key, l.label, l.text])) === JSON.stringify(b.map(l => [l.key, l.label, l.text]))
/** What a product pays its partner: a stay's weekend and peak nights have rates of their own (D313) */
export interface PaidRates { priceBasis: string, netRatePesewas: number | null, weekendRatePesewas: number | null, peakRatePesewas: number | null, publicPricePesewas: number | null }
/**
 * The prices that were signed, in words, when what a product pays isn't one
 * of them (#1381, D538); null when each rate of it is there. A schedule names
 * its prices by what the scout called them, not by product, so any of them
 * will do. One with no price at all is for the other checks to say. On
 * commission the partner is paid a share of what guests pay, which nobody
 * signed, whatever rate the product still has from before.
 */
export function rateNotSigned(schedule: AgreementLine[], p: PaidRates, commission: boolean): string | null {
  const signed = schedule.filter(l => l.key.startsWith('rate-')).map(l => l.text)
  const pays = [p.netRatePesewas, p.weekendRatePesewas, p.peakRatePesewas].filter(n => n != null)
  if (!pays.length && p.publicPricePesewas == null) return null
  if (!commission && p.netRatePesewas != null && pays.every(n => signed.includes(paidWords(n, p.priceBasis)))) return null
  return [...new Set(signed)].map(t => t.replace(/^We pay you /, '')).join(', or ')
}
/** Each line, once, and nothing else */
export const tickedAll = (schedule: AgreementLine[], ticked: string[]) => ticked.length === schedule.length && new Set(ticked).size === ticked.length && schedule.every(l => ticked.includes(l.key))

/** The body in parts for a page: its title, and each part's heading and lines */
export function agreementParts(body: string): { title: string, parts: Array<{ heading: string | null, lines: string[] }> } {
  const [title = '', ...rest] = body.split('\n\n')
  return { title, parts: rest.map((p) => { const lines = p.split('\n'); return /^\d+\. /.test(lines[0]!) ? { heading: lines[0]!, lines: lines.slice(1) } : { heading: null, lines } }) }
}

export const phoneEnding = (phone: string) => phone.slice(-3)

/** Words folded at the PDF's width, each line after the first pushed in */
export function foldLines(text: string, width = 96, inset = ''): string[] {
  const out: string[] = []
  let now = ''
  for (const word of text.split(/\s+/).filter(Boolean).flatMap(w => w.length > width - inset.length ? w.match(new RegExp(`.{1,${width - inset.length}}`, 'gu'))! : [w])) {
    if (now && now.length + 1 + word.length > width) { out.push(now); now = inset + word }
    else now = now ? `${now} ${word}` : (out.length ? inset : '') + word
  }
  return now ? [...out, now] : out
}

export interface SignedAgreement { status: string, ticked: string[] | null, version: string, party: string, body: string, schedule: AgreementLine[], textHash: string, phone: string, seller: string, signedName: string | null, signedAt: string | null, signedOn: string | null, countersignedName: string | null, countersignedAt: string | null }
const stamp = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} GMT`
/** The agreement as lines of a PDF: the text, the schedule, both signatures and its fingerprint */
export function agreementLines(a: SignedAgreement): string[] {
  const { parts } = agreementParts(a.body)
  const rule = '-'.repeat(96)
  return [
    ...parts.slice(0, -1).flatMap(p => [...(p.heading ? [p.heading] : []), ...p.lines.flatMap(l => foldLines(p.heading ? `- ${l}` : l, 96, p.heading ? '  ' : '')), '']),
    rule, 'Schedule', '', ...a.schedule.flatMap(l => foldLines(`[${a.ticked?.includes(l.key) ? 'x' : ' '}] ${l.label}: ${l.text}`, 96, '    ')), '', rule,
    ...parts.slice(-1).flatMap(p => p.lines.flatMap(l => foldLines(l))), '',
    ...(a.signedName ? foldLines(`Signed for ${a.party}: ${a.signedName}`, 96, '  ') : ['Not signed yet']),
    ...(a.signedAt ? foldLines(`${stamp(a.signedAt)}, each line of the schedule ticked, confirmed with a code sent to their number ending ${phoneEnding(a.phone)}`, 94).map(l => `  ${l}`) : []), '',
    ...(a.countersignedName ? foldLines(`Signed for ${a.seller}: ${a.countersignedName}`, 96, '  ') : [a.status === 'void' ? `Ended without a signature of ${a.seller}. It doesn't count` : `Not signed by ${a.seller} yet: it doesn't count until it is`]),
    ...(a.countersignedAt ? [`  ${stamp(a.countersignedAt)}, signed in with two-step sign-in`] : []), '',
    `Version ${a.version}. Fingerprint of the words and the schedule (SHA-256):`, a.textHash
  ]
}
