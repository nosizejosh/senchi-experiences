/**
 * The group's payment tracker (#102, D217): what each member sees of a split
 * booking. Everyone in the plan sees who has paid; amounts are the
 * organisers' only (and each payer's own), unless an organiser shows them
 * to everyone. Pure and unit-tested (`tests/unit/groups/group-money.test.ts`).
 */

export type PayState = 'paid' | 'deposit_paid' | 'part' | 'owes' | 'covered' | 'dropped'

export interface FullPayer {
  number: number
  firstName: string
  status: string
  sharePesewas: number | null
  paidPesewas: number
  leftPesewas: number
  nowPesewas: number
  me: boolean
}

export interface TrackedPayer {
  number: number
  firstName: string
  status: string
  state: PayState
  me: boolean
  /** null when hidden from this member */
  sharePesewas: number | null
  paidPesewas: number | null
  leftPesewas: number | null
  nowPesewas: number | null
  /** Organisers only: when they were last reminded (ISO), else null */
  remindedAt: string | null
  /** Organisers only: no reminder could reach them (a number outside Ghana until WhatsApp, #102) */
  unreachable: boolean
}

/** Where one payer stands, in words a member can see without amounts */
export function payState(p: Pick<FullPayer, 'status' | 'paidPesewas' | 'leftPesewas' | 'nowPesewas'>, deposit: boolean): PayState {
  if (p.status === 'covered') return 'covered'
  if (p.status === 'dropped') return 'dropped'
  if (p.leftPesewas <= 0) return 'paid'
  if (deposit && p.nowPesewas <= 0 && p.paidPesewas > 0) return 'deposit_paid'
  return p.paidPesewas > 0 ? 'part' : 'owes'
}

/**
 * The payers as this member sees them. `shown`: an organiser, or the
 * organisers showed amounts to everyone. `reminded`: payer number → when
 * last reminded, given to organisers only.
 */
export function trackPayers(payers: FullPayer[], o: { shown: boolean, deposit: boolean, reminded?: Map<number, Date> | null, unreachable?: Set<number> | null }): TrackedPayer[] {
  return payers.map((p) => {
    const see = o.shown || p.me
    return {
      number: p.number,
      firstName: p.firstName,
      status: p.status,
      state: payState(p, o.deposit),
      me: p.me,
      sharePesewas: see ? p.sharePesewas : null,
      paidPesewas: see ? p.paidPesewas : null,
      leftPesewas: see ? p.leftPesewas : null,
      nowPesewas: see ? p.nowPesewas : null,
      remindedAt: o.reminded?.get(p.number)?.toISOString() ?? null,
      unreachable: !!o.unreachable?.has(p.number)
    }
  })
}

/** How many have paid what's asked of them, of those paying (covered and dropped out count as settled, not paid) */
export function paidCount(payers: Array<{ state: PayState }>, deposit: boolean) {
  const paying = payers.filter(p => p.state !== 'covered' && p.state !== 'dropped')
  return { paid: paying.filter(p => p.state === 'paid' || (deposit && p.state === 'deposit_paid')).length, of: paying.length }
}
