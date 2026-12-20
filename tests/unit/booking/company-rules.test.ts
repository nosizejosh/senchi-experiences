/**
 * Companies and credit bounds as settings (#663, D273): the group's checks,
 * and each validator taking the bounds it is given rather than a number in
 * code. Defaults are the numbers as built; the settings can tighten them,
 * never pass the database's checks.
 */
import { describe, expect, it } from 'vitest'
import { amountRange, COMPANY_DEFAULTS, COMPANY_RULES } from '../../../layers/booking/shared/utils/companyRules'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { creditProblems } from '../../../layers/booking/shared/utils/credit'
import { accountProblems, cardProblems, lastCardDay, tidyAccount } from '../../../layers/booking/shared/utils/corporate'
import { checkBudget } from '../../../layers/groups/shared/utils/groupMoney'

const tight = { ...COMPANY_DEFAULTS, teamMoneyMinPesewas: 5_000, teamMoneyMaxPesewas: 2_000_000, cardMaxMonths: 6, creditDaysMax: 30, creditLimitMinPesewas: 10_000, creditLimitMaxPesewas: 10_000_000 }

describe('the companies group', () => {
  it('keeps today\'s numbers as its defaults', () => {
    expect(COMPANY_DEFAULTS).toEqual({ teamMoneyMinPesewas: 100, teamMoneyMaxPesewas: 100_000_000, cardMaxMonths: 12, creditDaysMax: 60, creditLimitMinPesewas: 100, creditLimitMaxPesewas: 100_000_000 })
    expect(checkRules(COMPANY_RULES, COMPANY_DEFAULTS)).toEqual({ settings: COMPANY_DEFAULTS })
    expect(checkRules(COMPANY_RULES, tight)).toEqual({ settings: tight })
  })

  it('never lets a bound pass what the database allows', () => {
    // corporate_account's and rate_card's checks: 1 to 60 days, GH₵1 to GH₵1,000,000, 365 days a card
    for (const f of COMPANY_RULES.fields) {
      if (f.kind !== 'number') continue
      expect(f.max).toBeLessThanOrEqual(f.key === 'cardMaxMonths' ? 12 : f.key === 'creditDaysMax' ? 60 : 100_000_000)
      expect(f.min).toBeGreaterThanOrEqual(f.key.endsWith('Pesewas') ? 100 : 1)
    }
    expect(checkRules(COMPANY_RULES, { ...COMPANY_DEFAULTS, cardMaxMonths: 13 })).toHaveProperty('error')
    expect(checkRules(COMPANY_RULES, { ...COMPANY_DEFAULTS, creditDaysMax: 61 })).toHaveProperty('error')
    expect(checkRules(COMPANY_RULES, { ...COMPANY_DEFAULTS, teamMoneyMaxPesewas: 100_000_001 })).toHaveProperty('error')
  })

  it('refuses a lowest at or above its highest', () => {
    expect(checkRules(COMPANY_RULES, { ...COMPANY_DEFAULTS, teamMoneyMinPesewas: 100_000, teamMoneyMaxPesewas: 100_000 })).toEqual({ error: 'The allowance and budget\'s lowest must be below their highest.' })
    expect(checkRules(COMPANY_RULES, { ...COMPANY_DEFAULTS, creditLimitMinPesewas: 1_000_000, creditLimitMaxPesewas: 100_000 })).toEqual({ error: 'The credit limit\'s lowest must be below its highest.' })
  })

  it('says a range in cedis', () => {
    expect(amountRange(100, 100_000_000)).toBe('GH₵1 to GH₵1,000,000')
    expect(amountRange(5_000, 2_000_000)).toBe('GH₵50 to GH₵20,000')
  })
})

describe('each record checks against the bounds it is given', () => {
  it('credit terms', () => {
    expect(creditProblems({ days: 45, limitPesewas: 5_000_000 })).toEqual([])
    expect(creditProblems({ days: 45, limitPesewas: 5_000_000 }, tight)).toEqual([{ field: 'days', message: 'Net days from 1 to 30 after the trip' }])
    expect(creditProblems({ days: 30, limitPesewas: 20_000_000 }, tight)).toEqual([{ field: 'limitPesewas', message: 'A credit limit from GH₵100 to GH₵100,000' }])
    expect(creditProblems({ days: 30, limitPesewas: 10_000_000 }, tight)).toEqual([])
  })

  it('a company\'s allowance and a team\'s budget share one pair', () => {
    const acme = (al: number) => tidyAccount({ name: 'Acme Ghana Ltd', defaultAllowancePesewas: al })
    expect(accountProblems(acme(1_000))).toEqual([])
    expect(accountProblems(acme(1_000), tight)).toEqual([{ field: 'defaultAllowancePesewas', message: 'An allowance from GH₵50 to GH₵20,000, or nothing' }])
    expect(accountProblems(acme(5_000), tight)).toEqual([])
    expect(checkBudget({ company: 'Axmed', perPersonPesewas: 1_000 })).toHaveProperty('budget')
    expect(checkBudget({ company: 'Axmed', perPersonPesewas: 1_000 }, tight)).toEqual({ error: 'The amount has to be from GH₵50 to GH₵20,000.' })
    expect(checkBudget({ company: 'Axmed', totalPesewas: 2_000_000 }, tight)).toHaveProperty('budget')
  })

  it('a rate card runs the months it is given, less a day', () => {
    expect(lastCardDay('2027-01-01')).toBe('2027-12-31')
    expect(lastCardDay('2028-02-29')).toBe('2029-02-28')
    expect(lastCardDay('2027-03-01')).toBe('2028-02-29')
    expect(lastCardDay('2027-01-01', 6)).toBe('2027-06-30')
    expect(lastCardDay('2027-08-31', 6)).toBe('2028-02-29')
    expect(lastCardDay('2027-01-31', 1)).toBe('2027-02-28')
    expect(lastCardDay('2027-12-15', 1)).toBe('2028-01-14')
    const card = (validTo: string) => ({ validFrom: '2027-01-01', validTo, note: null, prices: [{ productId: 'p', unitPricePesewas: 10_000 }] })
    expect(cardProblems(card('2027-12-31'), [])).toEqual([])
    expect(cardProblems(card('2027-12-31'), [], null, 6).map(p => p.message)).toEqual(['A card runs 6 months at most; agree the next as a new card'])
    expect(cardProblems(card('2027-06-30'), [], null, 6)).toEqual([])
    expect(cardProblems(card('2028-01-01'), []).map(p => p.message)).toEqual(['A card runs a year at most; agree the next year as a new card'])
  })

  it('every card a whole year can make fits the database\'s 365 days', () => {
    // rate_card_dates_check: validTo - validFrom <= 365, for every first day over a leap cycle
    const day = new Date(Date.UTC(2027, 0, 1))
    for (let i = 0; i < 4 * 366; i++) {
      const from = day.toISOString().slice(0, 10)
      const to = lastCardDay(from)
      expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBeLessThanOrEqual(365)
      day.setUTCDate(day.getUTCDate() + 1)
    }
  })
})
