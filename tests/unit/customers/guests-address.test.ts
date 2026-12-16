import { describe, expect, it } from 'vitest'
import { movedGuestsAddress } from '../../../layers/customers/shared/utils/guestsAddress'

describe('the old Customers address (#421, D140)', () => {
  it('moves to the Guests address, keeping the host and the search', () => {
    expect(movedGuestsAddress('/admin/senchi/customers')).toBe('/admin/senchi/guests')
    expect(movedGuestsAddress('/admin/senchi/customers/')).toBe('/admin/senchi/guests')
    expect(movedGuestsAddress('/admin/82brands/customers?q=ama')).toBe('/admin/82brands/guests?q=ama')
  })

  it('leaves every other address alone', () => {
    for (const url of ['/admin/senchi/guests', '/admin/senchi/customers/x', '/admin/customers', '/customers', '/api/customers', '/admin/senchi/inbox', '/admin/../customers', '//evil.example/customers']) {
      expect(movedGuestsAddress(url), url).toBeNull()
    }
  })
})
