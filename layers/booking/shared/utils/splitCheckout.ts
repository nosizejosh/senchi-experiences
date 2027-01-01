/**
 * Splitting a guest's payment to partners at checkout (#67, D290): which
 * stops, and how much, kept pure so the tests can run it. Integer pesewas.
 *
 * A share goes out at checkout only when the partner would keep all of it
 * whatever the guest did next: its own terms keep 100% from today. Anything
 * else waits for the Monday list, after the day has happened (D124).
 */
import type { PartnerTier } from '../../../catalogue/shared/utils/cancellation'
import { daysBetween, partnerKeeps } from './payouts'

export interface SplitLine {
  id: string
  partnerId: string | null
  hostId: string
  status: string
  onDate: string
  units: number | null
  unitNetPesewas: number | null
  /** Its whole pay, where that isn't units times the rate: nights at their own rates, or a smaller car agreed since (D534) */
  netPesewas?: number | null
  partnerTerms: PartnerTier[] | null
  swapped: boolean
  /** A share for this stop already went out, or may have */
  alreadySplit: boolean
}

/** Stops nobody still has to answer or price: the booking can't fall over on one (D80) */
const SETTLED = ['held', 'accepted', 'quoted']
const ENDED = ['cancelled', 'declined']

/** The stops whose partner may be paid now, soonest first; none while any stop of the booking still waits for an answer or a price */
export function splittable(lines: SplitLine[], today: string): SplitLine[] {
  if (lines.some(l => !SETTLED.includes(l.status) && !ENDED.includes(l.status))) return []
  return lines.filter(l => SETTLED.includes(l.status) && !l.swapped && !l.alreadySplit
    && l.partnerId && l.partnerId !== l.hostId
    && (l.units ?? 0) > 0 && (l.unitNetPesewas ?? 0) > 0
    && l.onDate >= today && partnerKeeps(l.partnerTerms, daysBetween(today, l.onDate)) === 100)
    .sort((a, b) => a.onDate.localeCompare(b.onDate) || a.id.localeCompare(b.id))
}

export interface SplitShare { lineId: string, partnerId: string, subaccount: string, amountPesewas: number }

/**
 * The shares in order, as far as the payment goes after Paystack's fee, which
 * 82Brands bears. A balance after a deposit is often less than what the
 * partners are due: the last share is then sent in part, and the list pays
 * the rest.
 */
export function fitShares(shares: SplitShare[], chargePesewas: number, feeRate: number): SplitShare[] {
  let room = chargePesewas - Math.ceil(chargePesewas * feeRate)
  return shares.flatMap((s) => {
    const amountPesewas = Math.min(s.amountPesewas, room)
    if (amountPesewas <= 0) return []
    room -= amountPesewas
    return [{ ...s, amountPesewas }]
  })
}

/** One entry per subaccount, as Paystack asks: a partner with two stops gets one share */
export function bySubaccount(shares: Pick<SplitShare, 'subaccount' | 'amountPesewas'>[]): { subaccount: string, share: number }[] {
  const sums = new Map<string, number>()
  for (const s of shares) sums.set(s.subaccount, (sums.get(s.subaccount) ?? 0) + s.amountPesewas)
  return [...sums].map(([subaccount, share]) => ({ subaccount, share }))
}

/** How much of each credit a payout takes, in order, until nothing is left to pay */
export function takeCredits(left: number, credits: { id: string, remaining: number }[]): { id: string, amountPesewas: number }[] {
  const out: { id: string, amountPesewas: number }[] = []
  for (const c of credits) {
    if (left <= 0) break
    const amountPesewas = Math.min(left, c.remaining)
    if (amountPesewas <= 0) continue
    out.push({ id: c.id, amountPesewas })
    left -= amountPesewas
  }
  return out
}

/** "MTN ••• 567": how a person recognises an account, never enough to use it */
export const payoutHint = (network: string, phone: string) => `${network} ••• ${phone.replace(/\D/g, '').slice(-3)}`

/** A Ghana mobile number: 0XXXXXXXXX or 233XXXXXXXXX, with or without + and spaces; null for anything else */
export function momoNumber(raw: string): string | null {
  const d = raw.replace(/[\s().-]/g, '').replace(/^\+/, '')
  const local = /^233\d{9}$/.test(d) ? `0${d.slice(3)}` : d
  return /^0[25]\d{8}$/.test(local) ? local : null
}
