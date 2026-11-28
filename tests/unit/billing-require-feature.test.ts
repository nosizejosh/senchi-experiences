import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock createError globally before any imports
vi.stubGlobal('createError', (options: any) => {
  const error = new Error(options.message || options.statusMessage)
  ;(error as any).statusCode = options.statusCode
  ;(error as any).statusMessage = options.statusMessage
  return error
})

// Mock dependencies with factory functions (hoisted)
vi.mock('#layers/billing/../../server/utils/auth', () => ({
  getAuthSession: vi.fn()
}))

vi.mock('#layers/billing/server/utils/subscriptionManager', () => ({
  canAccessFeature: vi.fn(),
  checkPlanLimit: vi.fn()
}))

// Import after mocks
import { requireFeature, requirePlanLimit } from '#layers/billing/server/utils/requireFeature'
import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { canAccessFeature, checkPlanLimit } from '#layers/billing/server/utils/subscriptionManager'

// Cast to mocked functions
const mockGetAuthSession = getAuthSession as ReturnType<typeof vi.fn>
const mockCanAccessFeature = canAccessFeature as ReturnType<typeof vi.fn>
const mockCheckPlanLimit = checkPlanLimit as ReturnType<typeof vi.fn>

describe('requireFeature Middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('requireFeature()', () => {
    it('should throw 401 when no session', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      await expect(
        requireFeature({} as any, 'apiAccess')
      ).rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Unauthorized'
      })
    })

    it('should throw 401 when session has no user', async () => {
      mockGetAuthSession.mockResolvedValue({ user: null })

      await expect(
        requireFeature({} as any, 'apiAccess')
      ).rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Unauthorized'
      })
    })

    it('should throw 403 when user lacks feature access', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })
      mockCanAccessFeature.mockResolvedValue(false)

      await expect(
        requireFeature({} as any, 'apiAccess')
      ).rejects.toMatchObject({
        statusCode: 403,
        statusMessage: 'Forbidden'
      })
    })

    it('should pass when user has feature access', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })
      mockCanAccessFeature.mockResolvedValue(true)

      // Should not throw
      await expect(
        requireFeature({} as any, 'apiAccess')
      ).resolves.toBeUndefined()
    })

    it('should call canAccessFeature with correct parameters', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })
      mockCanAccessFeature.mockResolvedValue(true)

      await requireFeature({} as any, 'customDomain')

      expect(mockCanAccessFeature).toHaveBeenCalledWith('user-123', 'customDomain')
    })

    it('should include feature name in error message', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })
      mockCanAccessFeature.mockResolvedValue(false)

      try {
        await requireFeature({} as any, 'advancedAnalytics')
      } catch (error: any) {
        expect(error.message).toContain('advancedAnalytics')
      }
    })
  })

  describe('requirePlanLimit()', () => {
    it('should throw 401 when no session', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      await expect(
        requirePlanLimit({} as any, 'maxProjects', 5)
      ).rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Unauthorized'
      })
    })

    it('should throw 401 when session has no user', async () => {
      mockGetAuthSession.mockResolvedValue({ user: null })

      await expect(
        requirePlanLimit({} as any, 'maxProjects', 5)
      ).rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Unauthorized'
      })
    })

    it('should throw 403 when limit exceeded', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })
      mockCheckPlanLimit.mockResolvedValue({
        allowed: false,
        limit: 3,
        current: 3
      })

      await expect(
        requirePlanLimit({} as any, 'maxProjects', 3)
      ).rejects.toMatchObject({
        statusCode: 403,
        statusMessage: 'Plan Limit Exceeded'
      })
    })

    it('should pass when under limit', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })
      mockCheckPlanLimit.mockResolvedValue({
        allowed: true,
        limit: 10,
        current: 5
      })

      // Should not throw
      await expect(
        requirePlanLimit({} as any, 'maxProjects', 5)
      ).resolves.toBeUndefined()
    })

    it('should call checkPlanLimit with correct parameters', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })
      mockCheckPlanLimit.mockResolvedValue({
        allowed: true,
        limit: 10,
        current: 7
      })

      await requirePlanLimit({} as any, 'maxUsers', 7)

      expect(mockCheckPlanLimit).toHaveBeenCalledWith('user-123', 'maxUsers', 7)
    })

    it('should include limit info in error message', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })
      mockCheckPlanLimit.mockResolvedValue({
        allowed: false,
        limit: 3,
        current: 3
      })

      try {
        await requirePlanLimit({} as any, 'maxProjects', 3)
      } catch (error: any) {
        expect(error.message).toContain('3')
        expect(error.message).toContain('maxProjects')
      }
    })
  })
})
