import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock createError globally before any imports
vi.stubGlobal('createError', (options: any) => {
  const error = new Error(options.message || options.statusMessage)
  ;(error as any).statusCode = options.statusCode
  ;(error as any).statusMessage = options.statusMessage
  return error
})

// Mock dependencies
vi.mock('../../server/utils/auth', () => ({
  getAuthSession: vi.fn()
}))

vi.mock('../../server/utils/db', () => ({
  useDB: vi.fn()
}))

vi.mock('../../server/utils/permissions', () => ({
  ac: { newRole: vi.fn() },
  roles: {},
  isRoleAtLeast: vi.fn(),
  getHighestRole: vi.fn()
}))

// Import after mocks
import { getAuthSession } from '../../server/utils/auth'
import { useDB } from '../../server/utils/db'
import { isRoleAtLeast, getHighestRole } from '../../server/utils/permissions'

// Cast to mocked functions
const mockGetAuthSession = getAuthSession as ReturnType<typeof vi.fn>
const mockUseDB = useDB as ReturnType<typeof vi.fn>
const mockIsRoleAtLeast = isRoleAtLeast as ReturnType<typeof vi.fn>
const mockGetHighestRole = getHighestRole as ReturnType<typeof vi.fn>

// Create mock database
const mockDb = {
  select: vi.fn().mockReturnThis(),
  from: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
  limit: vi.fn()
}

describe('requirePermission Middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseDB.mockResolvedValue(mockDb)
    mockGetHighestRole.mockReturnValue('member')
  })

  describe('Authentication Checks', () => {
    it('should throw 401 when no session', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      // Import dynamically to get fresh module with mocks
      const { requirePermission } = await import('../../server/utils/requirePermission')

      await expect(
        requirePermission({} as any, { project: ['read'] })
      ).rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Unauthorized'
      })
    })

    it('should throw 401 when session has no user', async () => {
      mockGetAuthSession.mockResolvedValue({ user: null })

      const { requirePermission } = await import('../../server/utils/requirePermission')

      await expect(
        requirePermission({} as any, { project: ['read'] })
      ).rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Unauthorized'
      })
    })
  })

  describe('Organization Checks', () => {
    it('should throw 400 when no active organization', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: null }
      })

      const { requirePermission } = await import('../../server/utils/requirePermission')

      await expect(
        requirePermission({} as any, { project: ['read'] })
      ).rejects.toMatchObject({
        statusCode: 400,
        statusMessage: 'Bad Request'
      })
    })
  })

  describe('Membership Checks', () => {
    it('should throw 403 when user is not a member of org', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockDb.limit.mockResolvedValue([]) // No membership found

      const { requirePermission } = await import('../../server/utils/requirePermission')

      await expect(
        requirePermission({} as any, { project: ['read'] })
      ).rejects.toMatchObject({
        statusCode: 403,
        statusMessage: 'Forbidden'
      })
    })
  })

  describe('checkPermission (non-throwing)', () => {
    it('should return allowed: false when not authenticated', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const { checkPermission } = await import('../../server/utils/requirePermission')

      const result = await checkPermission({} as any, { project: ['read'] })
      
      expect(result.allowed).toBe(false)
      expect(result.reason).toContain('authenticated')
    })

    it('should return allowed: false when no active org', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: null }
      })

      const { checkPermission } = await import('../../server/utils/requirePermission')

      const result = await checkPermission({} as any, { project: ['read'] })
      
      expect(result.allowed).toBe(false)
      expect(result.reason).toContain('organization')
    })
  })

  describe('requireRole', () => {
    it('should throw 403 when role is insufficient', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockDb.limit.mockResolvedValue([{ role: 'viewer' }])
      mockIsRoleAtLeast.mockReturnValue(false)

      const { requireRole } = await import('../../server/utils/requirePermission')

      await expect(
        requireRole({} as any, 'admin')
      ).rejects.toMatchObject({
        statusCode: 403,
        statusMessage: 'Forbidden'
      })
    })

    it('should pass when role is sufficient', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockDb.limit.mockResolvedValue([{ role: 'admin' }])
      mockIsRoleAtLeast.mockReturnValue(true)

      const { requireRole } = await import('../../server/utils/requirePermission')

      const result = await requireRole({} as any, 'admin')
      
      expect(result).toHaveProperty('userId', 'user-123')
      expect(result).toHaveProperty('orgId', 'org-456')
      expect(result).toHaveProperty('role', 'admin')
    })
  })

  describe('getUserRole', () => {
    it('should return null when not authenticated', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const { getUserRole } = await import('../../server/utils/requirePermission')

      const result = await getUserRole({} as any)
      
      expect(result).toBeNull()
    })

    it('should return null when no active org', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: null }
      })

      const { getUserRole } = await import('../../server/utils/requirePermission')

      const result = await getUserRole({} as any)
      
      expect(result).toBeNull()
    })

    it('should return role and orgId when valid', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockDb.limit.mockResolvedValue([{ role: 'admin' }])

      const { getUserRole } = await import('../../server/utils/requirePermission')

      const result = await getUserRole({} as any)
      
      expect(result).toEqual({
        role: 'admin',
        orgId: 'org-456'
      })
    })
  })
})
