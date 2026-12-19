/**
 * @fileoverview Unit Tests for RLS Database Clients
 *
 * Tests the RLS-aware database client (createRLSClient) and
 * admin database client (getAdminDB) functionality.
 *
 * Note: These are unit tests that mock database operations.
 * Integration tests with a real database would be needed to
 * verify actual RLS policy enforcement.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { H3Event } from 'h3'

// Mock the auth module with factory function (hoisted)
vi.mock('../../server/utils/auth', () => ({
  getAuthSession: vi.fn()
}))

// Mock the db module with factory function (hoisted)
vi.mock('../../server/utils/db', () => ({
  useDB: vi.fn()
}))

// Mock drivers
vi.mock('../../server/utils/drivers', () => ({
  getPgPool: vi.fn(() => ({}))
}))

// Mock runtime config
vi.mock('../../server/utils/runtimeConfig', () => ({
  runtimeConfig: {
    preset: 'node-server'
  },
  isNodeServer: () => true
}))

// Mock drizzle
vi.mock('drizzle-orm/node-postgres', () => ({
  drizzle: vi.fn(() => ({
    execute: vi.fn(),
    transaction: vi.fn(),
    select: vi.fn()
  }))
}))

// Import after mocks - use relative paths for test compatibility
import { createRLSClient, withRLS, requireRLSClient } from '../../server/utils/db-rls'
import { getAdminDB, withAdminDB } from '../../server/utils/db-admin'
import { getAuthSession } from '../../server/utils/auth'
import { useDB } from '../../server/utils/db'

// Cast to mocked functions for type safety
const mockGetAuthSession = getAuthSession as ReturnType<typeof vi.fn>
const mockUseDB = useDB as ReturnType<typeof vi.fn>

describe('RLS Database Clients', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('createRLSClient()', () => {
    it('should create client with authenticated context when user is logged in', async () => {
      const mockUser = {
        id: 'user-123',
        email: 'test@example.com',
        role: 'user'
      }

      mockGetAuthSession.mockResolvedValue({
        user: mockUser
      })

      const mockDb = {
        transaction: vi.fn(async (callback) => {
          const mockTx = {
            execute: vi.fn().mockResolvedValue(undefined)
          }
          return callback(mockTx)
        })
      }
      mockUseDB.mockResolvedValue(mockDb)

      const mockEvent = { headers: new Headers() } as unknown as H3Event

      const client = await createRLSClient(mockEvent)

      expect(client.isAuthenticated).toBe(true)
      expect(client.context).toEqual({
        userId: 'user-123',
        email: 'test@example.com',
        role: 'user',
        orgId: undefined
      })
    })

    it('should create client with null context when user is not logged in', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const mockDb = {
        transaction: vi.fn()
      }
      mockUseDB.mockResolvedValue(mockDb)

      const mockEvent = { headers: new Headers() } as unknown as H3Event

      const client = await createRLSClient(mockEvent)

      expect(client.isAuthenticated).toBe(false)
      expect(client.context).toBeNull()
    })

    it('should default role to "user" when not specified', async () => {
      const mockUser = {
        id: 'user-456',
        email: 'noRole@example.com'
        // role is undefined
      }

      mockGetAuthSession.mockResolvedValue({
        user: mockUser
      })

      const mockDb = { transaction: vi.fn() }
      mockUseDB.mockResolvedValue(mockDb)

      const mockEvent = { headers: new Headers() } as unknown as H3Event

      const client = await createRLSClient(mockEvent)

      expect(client.context?.role).toBe('user')
    })

    it('should set session variables when executing rls() callback', async () => {
      const mockUser = {
        id: 'user-789',
        email: 'rls@example.com',
        role: 'admin'
      }

      mockGetAuthSession.mockResolvedValue({ user: mockUser })

      const executeCalls: string[] = []
      const mockTx = {
        execute: vi.fn((sql) => {
          executeCalls.push(String(sql))
          return Promise.resolve(undefined)
        })
      }

      const mockDb = {
        transaction: vi.fn(async (callback) => callback(mockTx))
      }
      mockUseDB.mockResolvedValue(mockDb)

      const mockEvent = { headers: new Headers() } as unknown as H3Event
      const client = await createRLSClient(mockEvent)

      await client.rls(async (_tx: unknown) => {
        return 'test-result'
      })

      // Verify transaction was called
      expect(mockDb.transaction).toHaveBeenCalled()

      // Verify execute was called (for setting session variables)
      expect(mockTx.execute).toHaveBeenCalled()
    })

    it('should provide admin access that bypasses RLS', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123', email: 'test@example.com' }
      })

      const mockDb = {
        transaction: vi.fn(),
        select: vi.fn().mockReturnValue({ from: vi.fn() })
      }
      mockUseDB.mockResolvedValue(mockDb)

      const mockEvent = { headers: new Headers() } as unknown as H3Event
      const client = await createRLSClient(mockEvent)

      // admin property should be the raw db without RLS wrapper
      expect(client.admin).toBe(mockDb)
    })
  })

  describe('withRLS()', () => {
    it('should be a convenience wrapper for createRLSClient + rls()', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123', email: 'test@example.com', role: 'user' }
      })

      const mockTx = {
        execute: vi.fn().mockResolvedValue(undefined)
      }

      const mockDb = {
        transaction: vi.fn(async (callback) => callback(mockTx))
      }
      mockUseDB.mockResolvedValue(mockDb)

      const mockEvent = { headers: new Headers() } as unknown as H3Event

      const result = await withRLS(mockEvent, async (_tx: unknown) => {
        return 'query-result'
      })

      expect(result).toBe('query-result')
      expect(mockDb.transaction).toHaveBeenCalled()
    })
  })

  describe('requireRLSClient()', () => {
    it('should return client when user is authenticated', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123', email: 'test@example.com', role: 'user' }
      })

      const mockDb = { transaction: vi.fn() }
      mockUseDB.mockResolvedValue(mockDb)

      const mockEvent = { headers: new Headers() } as unknown as H3Event

      const client = await requireRLSClient(mockEvent)

      expect(client.isAuthenticated).toBe(true)
      expect(client.context).not.toBeNull()
    })

    it('should throw 401 error when user is not authenticated', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const mockDb = { transaction: vi.fn() }
      mockUseDB.mockResolvedValue(mockDb)

      const mockEvent = { headers: new Headers() } as unknown as H3Event

      await expect(requireRLSClient(mockEvent)).rejects.toMatchObject({
        statusCode: 401
      })
    })
  })

  describe('getAdminDB()', () => {
    it('should return a database client', () => {
      const db = getAdminDB()
      expect(db).toBeDefined()
    })

    it('should return singleton in node-server preset', () => {
      const db1 = getAdminDB()
      const db2 = getAdminDB()
      expect(db1).toBe(db2)
    })
  })

  describe('withAdminDB()', () => {
    it('should execute callback with admin database', async () => {
      const result = await withAdminDB(async (_db: unknown) => {
        expect(_db).toBeDefined()
        return 'admin-result'
      })

      expect(result).toBe('admin-result')
    })
  })
})

describe('RLS Context Extraction', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should extract all user fields correctly', async () => {
    const mockUser = {
      id: 'uuid-12345',
      email: 'complete@example.com',
      role: 'admin',
      name: 'Complete User',
      emailVerified: true
    }

    mockGetAuthSession.mockResolvedValue({ user: mockUser })

    const mockDb = { transaction: vi.fn() }
    mockUseDB.mockResolvedValue(mockDb)

    const mockEvent = { headers: new Headers() } as unknown as H3Event
    const client = await createRLSClient(mockEvent)

    expect(client.context).toEqual({
      userId: 'uuid-12345',
      email: 'complete@example.com',
      role: 'admin',
      orgId: undefined
    })
  })

  it('should handle session with undefined user gracefully', async () => {
    mockGetAuthSession.mockResolvedValue({ user: undefined })

    const mockDb = { transaction: vi.fn() }
    mockUseDB.mockResolvedValue(mockDb)

    const mockEvent = { headers: new Headers() } as unknown as H3Event
    const client = await createRLSClient(mockEvent)

    expect(client.isAuthenticated).toBe(false)
    expect(client.context).toBeNull()
  })
})
