import { afterEach, describe, expect, it } from 'vitest'
import { isSuperAdminEmail, isTenantSignupEnabled } from '../../../server/utils/tenantSignup'
import { isSystemAdmin } from '../../../server/utils/isSystemAdmin'

describe('platform role (D24)', () => {
  it('only sys-admin is a platform admin', () => {
    expect(isSystemAdmin('sys-admin')).toBe(true)
    expect(isSystemAdmin('admin')).toBe(false) // tenant admin lives on member.role, not user.role
    expect(isSystemAdmin('user')).toBe(false)
    expect(isSystemAdmin(undefined)).toBe(false)
  })
})

describe('tenant sign-up switch (D24)', () => {
  const saved = { ...process.env }
  afterEach(() => { process.env = { ...saved } })

  it('is off unless NUXT_TENANT_SIGNUP_ENABLED is true', () => {
    delete process.env.NUXT_TENANT_SIGNUP_ENABLED
    expect(isTenantSignupEnabled()).toBe(false)
    process.env.NUXT_TENANT_SIGNUP_ENABLED = 'false'
    expect(isTenantSignupEnabled()).toBe(false)
    process.env.NUXT_TENANT_SIGNUP_ENABLED = ' TRUE '
    expect(isTenantSignupEnabled()).toBe(true)
  })

  it('recognises super-admin emails case-insensitively', () => {
    process.env.NUXT_SUPER_ADMIN_EMAILS = 'Josh@Example.com, ops@example.com'
    expect(isSuperAdminEmail('josh@example.com')).toBe(true)
    expect(isSuperAdminEmail('OPS@example.com ')).toBe(true)
    expect(isSuperAdminEmail('someone@example.com')).toBe(false)
    expect(isSuperAdminEmail(undefined)).toBe(false)
  })
})
