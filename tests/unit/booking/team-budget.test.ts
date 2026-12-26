/**
 * Team budgets (#103, D219, D220): the company pays up to the allowance for
 * each person, each person pays what their part comes to above it, the
 * shares add up to the total, and the receipts say who paid what.
 */
import { describe, expect, it } from 'vitest'
import { allowanceOf, allowanceShares } from '../../../layers/booking/shared/utils/split'
import { checkBudget } from '../../../layers/groups/shared/utils/groupMoney'
import { receiptMessage, receiptSms, type ReceiptInput } from '../../../layers/booking/shared/utils/receipt'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const lines = [{ product: 'cruise', amountPesewas: 123_300 }, { product: 'dinner', amountPesewas: 60_000 }]
// Ama (the company's organiser, payer 0), Kwame (payer 1), Esi (payer 2) skips dinner
const people = [{ id: 'ama', skips: [], payer: 0 }, { id: 'kwame', skips: [], payer: 1 }, { id: 'esi', skips: ['dinner'], payer: 2 }]

describe('allowanceShares', () => {
  it('has each person pay only what their part is over the allowance; the company the rest', () => {
    const r = allowanceShares(183_300, lines, people, 3, new Set(), 3, 50_000)
    // Ama is the company's organiser: her own GH₵211 over the allowance is in the company's share, beyond the allowances (D220)
    expect(r).toEqual({ shares: [162_200, 21_100, 0], partOf: { ama: 71_100, kwame: 71_100, esi: 41_100 }, allowancesPesewas: 141_100 })
  })
  it('keeps an extra under the smallest share with the company, and anyone whose payer is the company', () => {
    expect(allowanceShares(183_300, lines, people, 3, new Set(), 3, 71_050)).toMatchObject({ shares: [183_300, 0, 0] })
    expect(allowanceShares(183_300, lines, people.map(p => ({ ...p, payer: 0 })), 3, new Set(), 3, 0)).toMatchObject({ shares: [183_300, 0, 0] })
  })
  it('places nobody named stay with the company', () => {
    const r = allowanceShares(400_000, [{ product: 'cruise', amountPesewas: 400_000 }], people.slice(0, 2), 4, new Set(), 2, 50_000)
    expect(r).toMatchObject({ shares: [350_000, 50_000] })
  })
  it('charges each person exactly their part over the allowance, whatever the allowance (an offer code scales the parts)', () => {
    // 173,300 against lines of 183,300: the parts scale to 67,221 · 67,221 · 38,858 (71,100 × 173,300 ÷ 183,300 and so on, rounded) (worked out from the lines, not the code)
    const parts = { ama: 67_221, kwame: 67_221, esi: 38_858 }
    for (const allowance of [100, 20_000, 41_100, 60_000, 70_000, 200_000]) {
      const r = allowanceShares(173_300, lines, people, 3, new Set(), 3, allowance)
      if ('error' in r) throw new Error(r.error)
      const over = (n: number) => (n - allowance >= 100 ? n - allowance : 0)
      expect(r.partOf).toEqual(parts)
      expect(r.shares.slice(1)).toEqual([over(parts.kwame), over(parts.esi)])
      expect(r.allowancesPesewas).toBe(Math.min(parts.ama, allowance) + Math.min(parts.kwame, allowance) + Math.min(parts.esi, allowance))
      expect(r.shares[0]).toBe(r.allowancesPesewas + Math.max(0, parts.ama - allowance) + (over(parts.kwame) ? 0 : Math.max(0, parts.kwame - allowance)) + (over(parts.esi) ? 0 : Math.max(0, parts.esi - allowance)))
    }
  })
  it('refuses a company share under the smallest share, and unpriced stops', () => {
    expect(allowanceShares(183_300, lines, people.map(p => ({ ...p, payer: 1 })), 3, new Set(), 3, 0)).toEqual({ error: 'The company\'s share would be under 1 cedi: raise the allowance, or split it another way.' })
    expect(allowanceShares(1, [{ product: 'cruise', amountPesewas: null }], people, 3, new Set(), 3, 100)).toEqual({ error: 'Every stop needs its price before the team can pay by its budget.' })
  })
})

describe('allowanceOf and checkBudget', () => {
  it('turns a whole team\'s budget into an allowance a person, rounded down', () => {
    expect(allowanceOf({ perPersonPesewas: 50_000, totalPesewas: null }, 3)).toBe(50_000)
    expect(allowanceOf({ perPersonPesewas: null, totalPesewas: 100_000 }, 3)).toBe(33_333)
  })
  it('takes a company name and one amount', () => {
    expect(checkBudget({ company: '  Axmed   Ghana ', perPersonPesewas: 50_000 })).toEqual({ budget: { company: 'Axmed Ghana', perPersonPesewas: 50_000, totalPesewas: null } })
    expect(checkBudget({ company: 'Axmed', perPersonPesewas: 50_000, totalPesewas: 1 })).toEqual({ error: 'Give an allowance per person, or a budget for the whole team.' })
    expect(checkBudget({ company: 'A', totalPesewas: 50_000 })).toMatchObject({ error: expect.stringMatching(/company's name/) })
    expect(checkBudget({ company: 'www.example.com', totalPesewas: 50_000 })).toMatchObject({ error: expect.stringMatching(/no links/) })
    expect(checkBudget({ company: 'Acme 024-412-3456', totalPesewas: 50_000 })).toMatchObject({ error: expect.stringMatching(/no links or numbers/) })
    expect(checkBudget({ company: 'Acme 024.412.3456', totalPesewas: 50_000 })).toMatchObject({ error: expect.stringMatching(/no links or numbers/) })
    expect(checkBudget({ company: 'Studio 54 Ltd', totalPesewas: 50_000 })).toMatchObject({ budget: { company: 'Studio 54 Ltd' } })
    expect(checkBudget({ company: 'Axmed', totalPesewas: 50 })).toEqual({ error: 'The amount has to be from GH₵1 to GH₵1,000,000.' })
  })
})

describe('the receipts', () => {
  const r: ReceiptInput = { kind: 'payment', brand: BRAND, sellerName: '82Brands', link: 'https://x.example/b', code: 'SNCH-1', tripDate: '2027-01-09', amountPesewas: 162_200, reference: 'SNCH-1-1', at: '2027-01-01T10:00:00Z', channel: 'card', paidPesewas: 183_300, refundedPesewas: 0, totalPesewas: 183_300 }
  it('the company\'s says what of it is the allowances and what goes beyond them', () => {
    const team = { company: 'Axmed Ghana', people: 3, allowancePesewas: 50_000, payer: 'company' as const, allowancesInThisPesewas: 141_100 }
    const m = receiptMessage({ ...r, team })
    expect(m.subject).toBe('Receipt: GH₵1,622.00 paid for SNCH-1 by Axmed Ghana')
    expect(m.text).toContain('Paid by: Axmed Ghana, for the team.\n  Allowances, up to GH₵500.00 a person for 3 people: GH₵1,411.00\n  Beyond the allowances (the organiser\'s own choices, places not named yet, people without a share of their own, small amounts, or a share Axmed Ghana took on): GH₵211.00\nEach person who chose more than the allowance and paid it themselves has their own receipt.')
    // A later payment, the allowances used up (a share it covered): all of it beyond
    expect(receiptMessage({ ...r, amountPesewas: 21_100, team: { ...team, allowancesInThisPesewas: 0 } }).text).not.toContain('Allowances,')
    expect(receiptSms({ ...r, team: { company: 'Axmed Ghana', people: 3, allowancePesewas: 50_000, payer: 'company' } })).toContain('GHS 1,622.00 paid for SNCH-1 by Axmed Ghana for the team, ref SNCH-1-1.')
  })
  it('a team member\'s says it\'s their part beyond the allowance', () => {
    const m = receiptMessage({ ...r, amountPesewas: 21_100, reference: 'SNCH-1-P2-1', team: { company: 'Axmed Ghana', people: 3, allowancePesewas: 50_000, payer: 'person' } })
    expect(m.subject).toBe('Receipt: GH₵211.00 paid for SNCH-1')
    expect(m.text).toContain('Your part beyond Axmed Ghana\'s allowance of GH₵500.00 a person. Axmed Ghana paid the rest.')
  })
})
