/** Which paper agreements need a photo or scan (#1436, D538) */
import { describe, expect, it } from 'vitest'
import { copyNeeded, PAPER_COPY_RULES } from '../../../layers/catalogue/shared/utils/paperCopyRules'
import { PARTNER_TYPES } from '../../../layers/catalogue/shared/utils/partnerTypes'

describe('a copy of a paper agreement', () => {
  const off = PAPER_COPY_RULES.defaults
  const lodges = { ...off, copy_lodge: 'yes' }
  it('nobody needs one to start, and every kind of partner can be asked', () => {
    expect(PAPER_COPY_RULES.fields.map(f => f.key).sort()).toEqual(PARTNER_TYPES.map(t => `copy_${t}`).sort())
    for (const t of [...PARTNER_TYPES, null]) expect(copyNeeded(null, t, off), String(t)).toBe(false)
  })
  it('goes by its kind', () => {
    expect([copyNeeded(null, 'lodge', lodges), copyNeeded(null, 'driver', lodges)]).toEqual([true, false])
  })
  it('what a sys-admin said of one partner comes first, either way', () => {
    expect([copyNeeded('not_needed', 'lodge', lodges), copyNeeded('needed', 'driver', lodges)]).toEqual([false, true])
  })
  it('with no kind written down it is Other', () => {
    expect([copyNeeded(null, null, { ...off, copy_other: 'yes' }), copyNeeded(null, null, lodges)]).toEqual([true, false])
  })
})
