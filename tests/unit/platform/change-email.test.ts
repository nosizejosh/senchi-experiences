/** Changing the email you sign in with (#711, D381); the whole way through is scripts/change-email-check.mjs */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../server/utils/drivers', () => ({ resendInstance: { emails: { send: vi.fn() } } }))
vi.mock('../../../server/utils/auditLogger', () => ({ logAuditEvent: vi.fn() }))
import { backWith, emailChangeOf } from '../../../server/utils/changeEmail'

const token = (payload: unknown) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`

describe('a change of sign-in email (#711, D381)', () => {
  it('knows a change\'s link from a new account\'s, and from nonsense', () => {
    expect(emailChangeOf(token({ email: 'a@x.test', updateTo: 'b@x.test', userId: 'u1', requestType: 'change-email-verification' }))).toEqual({ from: 'a@x.test', to: 'b@x.test', userId: 'u1' })
    for (const t of [token({ email: 'a@x.test' }), token({ email: 'a@x.test', updateTo: 'b@x.test' }), 'nonsense', '', undefined, null, 'a.%%%.c']) expect(emailChangeOf(t), String(t)).toBeNull()
  })

  it('goes back only to a page of ours, and says one thing there', () => {
    expect(backWith('/admin/senchi/settings?email=changed', 'sign-in-first')).toBe('/admin/senchi/settings?email=sign-in-first')
    for (const to of ['//evil.test/x', '/\\evil.test', 'https://evil.test', 'javascript:alert(1)', undefined, 7]) expect(backWith(to, 'in-use'), String(to)).toBe('/admin?email=in-use')
  })
})
