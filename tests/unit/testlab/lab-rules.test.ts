// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { LAB_CELLS, cellsForAccess, fitsCell, canCover, labCell } from '../../../layers/testlab/shared/utils/labMatrix'
import { DEFAULT_LAB_PAY, maxVerifiedMinutes, monthPay } from '../../../layers/testlab/shared/utils/labPay'
import { cedis } from '../../../layers/booking/shared/utils/receipt'

describe('device and network matrix (D64)', () => {
  it('phones for guest tests, the laptop for back office, nobody for sys-admin', () => {
    expect(cellsForAccess('guest').map(c => c.key)).toEqual(['iphone-safari-4g', 'samsung-chrome-wifi', 'tecno-chrome-slow', 'android-opera-4g'])
    expect(cellsForAccess('backoffice').map(c => c.key)).toEqual(['laptop-wifi'])
    expect(cellsForAccess('sysadmin')).toEqual([])
    expect(LAB_CELLS).toHaveLength(5)
  })
  it('a report fits its cell only on the right phone, browser and network', () => {
    const slow = labCell('tecno-chrome-slow')!
    expect(fitsCell(slow, { deviceKind: 'tecno-infinix', browser: 'chrome', network: 'patchy' })).toBe(true)
    expect(fitsCell(slow, { deviceKind: 'tecno-infinix', browser: 'chrome', network: 'wifi' })).toBe(false)
    expect(fitsCell(labCell('android-opera-4g')!, { deviceKind: 'samsung', browser: 'opera', network: '4g' })).toBe(true)
  })
  it('knows which testers can cover a cell from their devices', () => {
    expect(canCover(labCell('iphone-safari-4g')!, [{ kind: 'iphone', browsers: ['safari'] }])).toBe(true)
    expect(canCover(labCell('iphone-safari-4g')!, [{ kind: 'iphone', browsers: ['chrome'] }])).toBe(false)
  })
})

describe('pay (D64)', () => {
  it('caps verified minutes at 1.5 times the standard', () => {
    expect(maxVerifiedMinutes(20, 10, 1.5)).toBe(15)
    expect(maxVerifiedMinutes(7, 10, 1.5)).toBe(7)
    expect(maxVerifiedMinutes(9, 5, 1.5)).toBe(8)
  })
  it('works out base, bonus within 10% and the monthly cap', () => {
    const { lines, totalPesewas, overCap } = monthPay([
      { testerId: 'a', verifiedMinutes: 240, newIssue: true },
      { testerId: 'a', verifiedMinutes: 240, newIssue: true },
      { testerId: 'a', verifiedMinutes: 30, newIssue: true },
      { testerId: 'b', verifiedMinutes: 90, newIssue: false }
    ], DEFAULT_LAB_PAY)
    const a = lines.find(l => l.testerId === 'a')!
    expect(a.verifiedMinutes).toBe(510)
    expect(a.basePesewas).toBe(29750)
    expect(a.bonusPesewas).toBe(2975)
    expect(a.overHours).toBe(true)
    expect(lines.find(l => l.testerId === 'b')!.totalPesewas).toBe(5250)
    expect(totalPesewas).toBe(37975)
    expect(overCap).toBe(false)
    expect(cedis(37975)).toBe('GH₵379.75')
  })
})
