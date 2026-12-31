/** #1139: how long a business a scout found is kept */
import { describe, expect, it } from 'vitest'
import { RETENTION_DEFAULTS } from '../../../layers/booking/shared/utils/retentionRules'
import { prospectKeptUntil } from '../../../layers/field/shared/utils/prospectKept'

describe('prospectKeptUntil', () => {
  const last = new Date('2027-08-31T23:30:00Z')
  it.each([['found', '2028-08-31'], ['talking', '2028-08-31'], ['agreed', '2028-08-31'], ['declined', '2028-02-29']])('%s: %s', (status, day) => {
    expect(prospectKeptUntil({ status, last }, RETENTION_DEFAULTS)).toBe(day)
  })
  it('follows the periods it is given', () => {
    expect(prospectKeptUntil({ status: 'declined', last }, { prospectMonths: 24, prospectNoMonths: 1 })).toBe('2027-09-30')
  })
})
