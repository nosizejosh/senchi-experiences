import { describe, expect, it } from 'vitest'
import { ADMIN_READABLE_TABLES, isAdminReadableTable } from '../../../server/utils/adminTables'

describe('admin table allow-list (D27)', () => {
  it('never exposes secrets', () => {
    for (const t of ['account', 'session', 'jwks', 'verification', 'processedWebhook', 'orgKindRequest']) {
      expect(isAdminReadableTable(t)).toBe(false)
    }
  })
  it('allows the tables the System pages need', () => {
    for (const t of ['user', 'file', 'auditLog']) expect(isAdminReadableTable(t)).toBe(true)
    expect(ADMIN_READABLE_TABLES).not.toContain('account')
  })
})
