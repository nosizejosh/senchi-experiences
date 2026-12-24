/**
 * Guest prices and publishing rules (#28, TRD Pricing): markup, Paystack's
 * 1.95% built in, rounded up to the cedi; commission basis keeps the
 * partner's price; nothing publishes without every check.
 */
import { describe, expect, it } from 'vitest'
import { PAYSTACK_FEE_GH, guestPricePesewas, marginPesewas } from '../../../layers/catalogue/shared/utils/pricing'
import { publishBlockers, saveBlockers } from '../../../layers/catalogue/shared/utils/productRules'

const net = (netRatePesewas: number | null, markupPercent = 15) => ({ rateBasis: 'net_rate', netRatePesewas, publicPricePesewas: null, markupPercent })

describe('guestPricePesewas', () => {
  it('adds markup, grosses up for the Paystack fee and rounds up to the cedi', () => {
    // GH₵350 net → 402.50 with 15% → 410.51 after 1.95% → GH₵411
    expect(guestPricePesewas(net(35000))).toBe(41100)
    // Accra transfer GH₵1,200 a car → GH₵1,408
    expect(guestPricePesewas(net(120000))).toBe(140800)
    expect(guestPricePesewas(net(10000, 0))).toBe(10200)
  })

  it('always lands on whole cedis and never below what we must recover', () => {
    for (let pesewas = 0; pesewas <= 500000; pesewas += 1337) {
      const price = guestPricePesewas(net(pesewas))!
      expect(price % 100).toBe(0)
      expect(price * (1 - PAYSTACK_FEE_GH)).toBeGreaterThanOrEqual(pesewas * 1.15 - 0.5)
    }
  })

  it('uses the partner price on the commission basis, rounded up', () => {
    expect(guestPricePesewas({ rateBasis: 'commission', netRatePesewas: null, publicPricePesewas: 50050, markupPercent: 15 })).toBe(50100)
  })

  it('has no price without a rate', () => {
    expect(guestPricePesewas(net(null))).toBeNull()
    expect(guestPricePesewas({ rateBasis: 'commission', netRatePesewas: 1, publicPricePesewas: null, markupPercent: 15 })).toBeNull()
  })

  it('shows what we keep after the partner and the fee', () => {
    // 41100 - fee 801 - partner 35000
    expect(marginPesewas(net(35000))).toBe(5299)
    expect(marginPesewas({ rateBasis: 'commission', netRatePesewas: null, publicPricePesewas: 100000, markupPercent: 15, commissionPercent: 15 })).toBe(15000 - 1950)
  })
})

describe('publishBlockers', () => {
  const ready = { rateInWriting: true, termsOnFile: true, testedOn: '2027-02-14', guestPricePesewas: 41100, needsLicence: false, licenceOnFile: false, rateIsEstimate: false, partnershipStatus: 'active' }

  it('is empty when every check passes', () => {
    expect(publishBlockers(ready)).toEqual([])
  })

  it.each([
    ['rateInWriting', false],
    ['termsOnFile', false],
    ['testedOn', null],
    ['guestPricePesewas', null],
    ['rateIsEstimate', true],
    ['partnershipStatus', 'paused']
  ])('blocks when %s is %j', (key, value) => {
    expect(publishBlockers({ ...ready, [key]: value })).toHaveLength(1)
  })

  it('needs the licence for water and tour products (D7)', () => {
    expect(publishBlockers({ ...ready, needsLicence: true })).toHaveLength(1)
    expect(publishBlockers({ ...ready, needsLicence: true, licenceOnFile: true })).toEqual([])
  })
})

describe('saveBlockers: saving a product already on sale (#618, D281)', () => {
  const onSale = { rateInWriting: true, termsOnFile: true, testedOn: '2027-02-14', guestPricePesewas: 70400, needsLicence: false, licenceOnFile: true, rateIsEstimate: true, partnershipStatus: null, netRatePesewas: 60000, publicPricePesewas: null, markupPercent: 15, priceBasis: 'night', status: 'published' }
  const estimate = ['The rate is still marked as an estimate']

  it('lets an edit through that leaves an old blocker as it was', () => {
    expect(saveBlockers(onSale, onSale)).toEqual([])
    expect(saveBlockers({ ...onSale, partnershipStatus: 'paused' }, { ...onSale, partnershipStatus: 'paused', rateIsEstimate: false })).toEqual([])
  })
  it.each([['draft'], ['unpublished']])('still needs every check to publish from %s', (status) => {
    expect(saveBlockers({ ...onSale, status }, onSale)).toEqual(estimate)
  })
  it('refuses a blocker the save adds', () => {
    expect(saveBlockers({ ...onSale, rateIsEstimate: false }, onSale)).toEqual(estimate)
    expect(saveBlockers(onSale, { ...onSale, termsOnFile: false })).toEqual(['The partner\'s terms are not on file'])
    expect(saveBlockers(onSale, { ...onSale, testedOn: null })).toEqual(['Not yet tested in person'])
  })
  it.each([['netRatePesewas', 65000], ['publicPricePesewas', 80000], ['markupPercent', 20], ['priceBasis', 'per_person']])('refuses a new rate (%s) that is still an estimate, and takes a confirmed one', (key, value) => {
    expect(saveBlockers(onSale, { ...onSale, [key]: value })).toEqual(estimate)
    expect(saveBlockers(onSale, { ...onSale, [key]: value, rateIsEstimate: false })).toEqual([])
  })
  it('refuses a new price while the partnership is paused', () => {
    const paused = { ...onSale, rateIsEstimate: false, partnershipStatus: 'paused' }
    expect(saveBlockers(paused, paused)).toEqual([])
    expect(saveBlockers(paused, { ...paused, netRatePesewas: 65000 })).toEqual(['The partnership is not active'])
  })
})
