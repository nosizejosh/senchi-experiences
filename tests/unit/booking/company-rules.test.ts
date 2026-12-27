/**
 * Companies and credit bounds as settings (#663, D273): the group's checks,
 * and each validator taking the bounds it is given rather than a number in
 * code. Defaults are the numbers as built; the settings can tighten or raise
 * them (#687, D289), never past the database's checks.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { amountRange, COMPANY_DEFAULTS, COMPANY_LIMITS, COMPANY_RULES } from '../../../layers/booking/shared/utils/companyRules'
import { linkDay } from '../../../layers/booking/server/utils/bookingLink'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { creditProblems } from '../../../layers/booking/shared/utils/credit'
import { accountProblems, cardProblems, lastCardDay, tidyAccount } from '../../../layers/booking/shared/utils/corporate'
import { checkBudget } from '../../../layers/groups/shared/utils/groupMoney'

const tight = { ...COMPANY_DEFAULTS, teamMoneyMinPesewas: 5_000, teamMoneyMaxPesewas: 2_000_000, cardMaxMonths: 6, creditDaysMax: 30, creditLimitMinPesewas: 10_000, creditLimitMaxPesewas: 10_000_000 }

describe('the companies group', () => {
  it('keeps today\'s numbers as its defaults', () => {
    expect(COMPANY_DEFAULTS).toEqual({ teamMoneyMinPesewas: 100, teamMoneyMaxPesewas: 100_000_000, cardMaxMonths: 12, creditDaysMax: 60, creditLimitMinPesewas: 100, creditLimitMaxPesewas: 100_000_000, cancelCharge: 'by_hand', bankShares: 'on' })
    expect(checkRules(COMPANY_RULES, COMPANY_DEFAULTS)).toEqual({ settings: COMPANY_DEFAULTS })
    expect(checkRules(COMPANY_RULES, tight)).toEqual({ settings: tight })
  })

  it('never lets a bound pass what the database allows', () => {
    // Read from corporate_account's and rate_card's own checks, so a change to them is seen here
    const schema = readFileSync(resolve(__dirname, '../../../server/database/schema/corporate.ts'), 'utf8')
    const between = (name: string, column: string) => {
      const line = schema.split('\n').find(l => l.includes(`'${name}'`))!
      const m = line.match(new RegExp(`\\$\\{t\\.${column}\\} between (\\d+) and (\\d+)`))!
      return [Number(m[1]), Number(m[2])]
    }
    const [allowanceMin, allowanceMax] = between('corporate_account_allowance_check', 'defaultAllowancePesewas')
    const [daysMin, daysMax] = between('corporate_account_credit_check', 'creditDays')
    const [limitMin, limitMax] = between('corporate_account_credit_check', 'creditLimitPesewas')
    const cardDays = Number(schema.match(/\$\{t\.validTo\} - \$\{t\.validFrom\} <= (\d+)/)![1])
    const field = (key: string) => COMPANY_RULES.fields.find(f => f.key === key) as { min: number, max: number }
    expect([allowanceMin, allowanceMax, daysMin, daysMax, limitMin, limitMax, cardDays]).toEqual([100, 1_000_000_000, 1, 120, 100, 1_000_000_000, 730])
    // What a record already granted is kept inside is the database's own limits, and each field's most is exactly them
    expect(COMPANY_LIMITS).toEqual({ teamMoneyMinPesewas: allowanceMin, teamMoneyMaxPesewas: allowanceMax, cardMaxMonths: 24, creditDaysMax: daysMax, creditLimitMinPesewas: limitMin, creditLimitMaxPesewas: limitMax })
    expect(['teamMoneyMaxPesewas', 'cardMaxMonths', 'creditDaysMax', 'creditLimitMaxPesewas'].map(k => field(k).max)).toEqual([allowanceMax, 24, daysMax, limitMax])
    expect(field('teamMoneyMinPesewas').min).toBeGreaterThanOrEqual(allowanceMin)
    expect(field('teamMoneyMaxPesewas').max).toBeLessThanOrEqual(allowanceMax)
    expect(field('creditDaysMax').max).toBeLessThanOrEqual(daysMax)
    expect(field('creditDaysMax').min).toBeGreaterThanOrEqual(daysMin)
    expect(field('creditLimitMinPesewas').min).toBeGreaterThanOrEqual(limitMin)
    expect(field('creditLimitMaxPesewas').max).toBeLessThanOrEqual(limitMax)
    // The longest card the months allow, from any first day over a leap cycle, fits the check
    const day = new Date(Date.UTC(2027, 0, 1))
    for (let i = 0; i < 4 * 366; i++) {
      const from = day.toISOString().slice(0, 10)
      expect((Date.parse(lastCardDay(from, field('cardMaxMonths').max)) - Date.parse(from)) / 86_400_000).toBeLessThanOrEqual(cardDays)
      day.setUTCDate(day.getUTCDate() + 1)
    }
    expect(checkRules(COMPANY_RULES, { ...COMPANY_DEFAULTS, cardMaxMonths: 25 })).toHaveProperty('error')
    expect(checkRules(COMPANY_RULES, { ...COMPANY_DEFAULTS, creditDaysMax: 121 })).toHaveProperty('error')
    expect(checkRules(COMPANY_RULES, { ...COMPANY_DEFAULTS, teamMoneyMaxPesewas: 1_000_000_001 })).toHaveProperty('error')
  })

  it('can be raised past the numbers as built, up to the limits (#687)', () => {
    const raised = { ...COMPANY_DEFAULTS, ...COMPANY_LIMITS }
    expect(checkRules(COMPANY_RULES, raised)).toEqual({ settings: raised })
    expect(creditProblems({ days: 120, limitPesewas: 1_000_000_000 }, raised)).toEqual([])
    expect(creditProblems({ days: 120, limitPesewas: 5_000_000 })).toEqual([{ field: 'days', message: 'Net days from 1 to 60 after the trip' }])
    expect(lastCardDay('2027-03-01', 24)).toBe('2029-02-28')
  })

  it('lets a link that pays outlast long credit (#687)', () => {
    expect(linkDay({ onDate: '2027-03-01', creditDueOn: '2027-06-29' })).toBe('2027-06-29')
    expect(linkDay({ onDate: '2027-03-01', creditDueOn: null })).toBe('2027-03-01')
    // A cancelled booking's charge can be due before the trip's day
    expect(linkDay({ onDate: '2027-03-01', creditDueOn: '2027-02-10' })).toBe('2027-03-01')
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
})
