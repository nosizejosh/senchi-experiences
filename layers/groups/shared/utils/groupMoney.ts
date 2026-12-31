/**
 * The group's payment tracker (#102, D217): what each member sees of a split
 * booking. Everyone in the plan sees who has paid; amounts are the
 * organisers' only (and each payer's own), unless an organiser shows them
 * to everyone. Pure and unit-tested (`tests/unit/groups/group-money.test.ts`).
 */
import { amountRange, COMPANY_DEFAULTS, type CompanyRules } from '../../../booking/shared/utils/companyRules'

export type PayState = 'paid' | 'deposit_paid' | 'part' | 'owes' | 'covered' | 'dropped' | 'free'

export interface FullPayer {
  number: number
  firstName: string
  status: string
  sharePesewas: number | null
  paidPesewas: number
  leftPesewas: number
  nowPesewas: number
  me: boolean
  /** The organiser, whose place is free and who has nothing to pay (#1100) */
  free?: boolean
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
  /** Organisers only: no reminder could reach them (no email, and a number neither WhatsApp nor a text gets to, #102) */
  unreachable: boolean
}

/** Where one payer stands, in words a member can see without amounts */
export function payState(p: Pick<FullPayer, 'status' | 'paidPesewas' | 'leftPesewas' | 'nowPesewas' | 'free'>, deposit: boolean): PayState {
  if (p.status === 'covered') return 'covered'
  if (p.status === 'dropped') return 'dropped'
  if (p.free) return 'free'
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
  const paying = payers.filter(p => p.state !== 'covered' && p.state !== 'dropped' && p.state !== 'free')
  return { paid: paying.filter(p => p.state === 'paid' || (deposit && p.state === 'deposit_paid')).length, of: paying.length }
}

/**
 * A team budget an organiser sets (#103, D219): the company's name as it
 * goes on its receipt (2 to 60 characters, no links or phone numbers), and
 * an allowance per person or a budget for the whole team, in whole
 * pesewas, inside System → Bookings' bounds (GH₵1 to GH₵1,000,000 by default, #663).
 */
export function checkBudget(input: { company: string, perPersonPesewas?: number | null, totalPesewas?: number | null }, b: Pick<CompanyRules, 'teamMoneyMinPesewas' | 'teamMoneyMaxPesewas'> = COMPANY_DEFAULTS): { budget: { company: string, perPersonPesewas: number | null, totalPesewas: number | null } } | { error: string } {
  const company = input.company.replace(/\s+/g, ' ').trim()
  if (company.length < 2 || company.length > 60) return { error: 'Give the company\'s name, as it should be on its receipt (2 to 60 characters).' }
  // Shown to everyone in the plan and on receipts: no links, no phone number however it's spaced (as a note, D176), no markup
  if (/https?:|www\.|\.(com|org|net|gh)\b|[<>]|(?:\d[\s\-.()]*){7}/i.test(company)) return { error: 'Just the company\'s name, please: no links or numbers.' }
  const per = input.perPersonPesewas ?? null
  const total = input.totalPesewas ?? null
  if ((per == null) === (total == null)) return { error: 'Give an allowance per person, or a budget for the whole team.' }
  const amount = (per ?? total)!
  // System → Bookings' bounds (#663), the same as a company's allowance (D253)
  if (!Number.isInteger(amount) || amount < b.teamMoneyMinPesewas || amount > b.teamMoneyMaxPesewas) return { error: `The amount has to be from ${amountRange(b.teamMoneyMinPesewas, b.teamMoneyMaxPesewas)}.` }
  return { budget: { company, perPersonPesewas: per, totalPesewas: total } }
}
