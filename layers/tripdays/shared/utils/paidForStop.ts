import { planCancel } from '../../../booking/shared/utils/cancel'

/** What the guest paid for one stop, after any offer code: what cancelling would keep of it if its terms gave nothing back */
export function paidForStop(line: { amountPesewas: number | null, inStay?: boolean }, b: { totalPesewas: number | null, discountPesewas: number, ordersPesewas?: number, onDate: string }, today: string): number {
  const nothingBack = [{ minDaysBefore: 0, refundPercent: 0 }]
  return planCancel({
    why: 'guest', status: 'paid', tripDate: b.onDate < today ? today : b.onDate, today, policy: nothingBack,
    lines: [{ amountPesewas: line.amountPesewas, status: 'accepted', refundTiers: nothingBack, inStay: line.inStay }],
    payments: [], totalPesewas: b.totalPesewas, discountPesewas: b.discountPesewas, ordersPesewas: b.ordersPesewas
  }).termsKeepPesewas
}
