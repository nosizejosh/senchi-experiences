/** Changing the email you sign in with (#711, D381); the whole way through is scripts/change-email-check.mjs */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../server/utils/drivers', () => ({ resendInstance: { emails: { send: vi.fn() } } }))
vi.mock('../../../layers/activity/server/utils/trace', () => ({ trace: vi.fn() }))
import { emailChangeOf, settingsWith } from '../../../server/utils/changeEmail'

const token = (payload: unknown) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`

describe('a change of sign-in email (#711, D381)', () => {
  it('knows a change\'s link from a new account\'s, and from nonsense', () => {
    expect(emailChangeOf(token({ email: 'a@x.test', updateTo: 'b@x.test', userId: 'u1', requestType: 'change-email-verification' }))).toEqual({ from: 'a@x.test', to: 'b@x.test', userId: 'u1' })
    for (const t of [token({ email: 'a@x.test' }), token({ email: 'a@x.test', updateTo: 'b@x.test' }), 'nonsense', '', undefined, null, 'a.%%%.c']) expect(emailChangeOf(t), String(t)).toBeNull()
  })

  it('opens only a page of ours, however the address is dressed up', () => {
    expect(settingsWith('/admin/senchi/settings', 'a.b.c')).toBe('/admin/senchi/settings?change-email=a.b.c')
    expect(settingsWith('/admin/senchi/settings?next=//evil.test', 't')).toBe('/admin/senchi/settings?change-email=t')
    for (const to of ['//evil.test/x', '/\\evil.test', '/.//evil.test/x', '/a/..//evil.test', '/%2e//evil.test', 'https://evil.test', 'javascript:alert(1)', undefined, 7]) expect(settingsWith(to, 't'), String(to)).toBe('/admin?change-email=t')
  })
})
