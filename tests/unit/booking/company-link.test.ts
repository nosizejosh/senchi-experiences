import { describe, expect, it } from 'vitest'
import { COMPANY_LINK_KEY, COMPANY_TOKEN, readCompanyLink } from '../../../layers/booking/shared/utils/companyLink'

const store = (v: unknown) => {
  const m = new Map<string, string>(v === undefined ? [] : [[COMPANY_LINK_KEY, typeof v === 'string' ? v : JSON.stringify(v)]])
  return { getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => { m.delete(k) }, has: () => m.has(COMPANY_LINK_KEY) }
}
const token = 'A'.repeat(16) + 'b_-'.padEnd(16, 'z')

describe('a company booking link kept on the phone (#585, D256)', () => {
  it('a token is 32 characters of base64url, as 24 random bytes make', () => {
    expect(COMPANY_TOKEN.test(Buffer.from(new Uint8Array(24).fill(255)).toString('base64url'))).toBe(true)
    expect(COMPANY_TOKEN.test('short')).toBe(false)
    expect(COMPANY_TOKEN.test('x'.repeat(31) + '/')).toBe(false)
  })
  it('is read back until its last day, then forgotten', () => {
    const live = store({ token, name: 'Acme Ghana Ltd', expiresOn: '2027-06-30' })
    expect(readCompanyLink(live, '2027-06-30')).toEqual({ token, name: 'Acme Ghana Ltd', expiresOn: '2027-06-30' })
    expect(live.has()).toBe(true)
    const old = store({ token, name: 'Acme Ghana Ltd', expiresOn: '2027-06-29' })
    expect(readCompanyLink(old, '2027-06-30')).toBeNull()
    expect(old.has()).toBe(false)
  })
  it('anything else kept under the key is forgotten, and no storage is no link', () => {
    for (const bad of [{ token: 'nope', name: 'X', expiresOn: '2099-01-01' }, { token, expiresOn: '2099-01-01' }, '{not json']) {
      const s = store(bad)
      expect(readCompanyLink(s, '2027-01-01')).toBeNull()
    }
    expect(readCompanyLink(store(undefined), '2027-01-01')).toBeNull()
    expect(readCompanyLink(null)).toBeNull()
  })
})
