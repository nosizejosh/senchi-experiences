/** #730, D328: with payouts switched off nothing of a host's own is ever owed, joins the list or can be paid. CI's server runs with them on, so this is the check for off */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const service = { enabled: false }
vi.mock('../../../layers/payments/server/utils/payouts', () => ({ usePayoutService: () => service }))
const history = vi.fn(async () => ({ at: () => ({ payOwn: 'on' }), changes: [new Date('2026-01-05')] }))
vi.mock('../../../server/utils/ruleSettings', () => ({ hostRulesOverTime: history }))
const execute = vi.fn(async () => ({ rows: [{ id: 'h1' }] }))
const db = { execute } as never

describe('payouts switched off', () => {
  beforeEach(() => {
    service.enabled = false
    execute.mockClear()
  })
  it('no host is paid, nothing is owed and nothing waits, without asking the database', async () => {
    const { ownStops, paidHosts } = await import('../../../layers/booking/server/utils/hostStops')
    expect((await paidHosts(db, null)).size).toBe(0)
    expect(await ownStops(db, null, '2027-02-01')).toEqual({ owed: [], waiting: [] })
    expect(execute).not.toHaveBeenCalled()
  })
  it('a payout left from before is refused, and no host can be switched on', async () => {
    const { hostBlockedOn, hostPayProblem } = await import('../../../layers/booking/server/utils/hostStops')
    expect(await hostBlockedOn(db, { id: 'p', organizationId: 'h1' }, '2027-02-01')).toMatch(/switched off/)
    expect(hostPayProblem({ key: 'host-pay' }, { payOwn: 'on' })).toMatch(/switched off/)
    expect(hostPayProblem({ key: 'host-pay' }, { payOwn: 'off' })).toBeNull()
  })
  it('on, the host counts from the day it was switched on', async () => {
    service.enabled = true
    const { hostPayProblem, paidHosts } = await import('../../../layers/booking/server/utils/hostStops')
    expect([...await paidHosts(db, null)]).toEqual([['h1', '2026-01-05']])
    expect(hostPayProblem({ key: 'host-pay' }, { payOwn: 'on' })).toBeNull()
  })
})
