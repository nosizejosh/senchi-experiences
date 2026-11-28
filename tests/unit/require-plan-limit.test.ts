import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock createError globally before any imports
vi.stubGlobal('createError', (options: any) => {
  const error = new Error(options.message || options.statusMessage)
  ;(error as any).statusCode = options.statusCode
  ;(error as any).statusMessage = options.statusMessage
  return error
})

// Mock dependencies
vi.mock('#layers/billing/../../server/utils/auth', () => ({
  getAuthSession: vi.fn()
}))

vi.mock('#layers/billing/server/utils/subscriptionManager', () => ({
  getUserPlanDetails: vi.fn()
}))

vi.mock('#layers/billing/server/utils/plans', () => ({
  getPlan: vi.fn()
}))

// Import after mocks
import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { getUserPlanDetails } from '#layers/billing/server/utils/subscriptionManager'
import { getPlan } from '#layers/billing/server/utils/plans'

// Cast to mocked functions
const mockGetAuthSession = getAuthSession as ReturnType<typeof vi.fn>
const mockGetUserPlanDetails = getUserPlanDetails as ReturnType<typeof vi.fn>
const mockGetPlan = getPlan as ReturnType<typeof vi.fn>

describe('requirePlanLimit Middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Authentication Checks', () => {
    it('should throw 401 when no session', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const { requirePlanLimit } = await import('#layers/billing/server/utils/requirePlanLimit')

      await expect(
        requirePlanLimit({} as any, 'maxProjects', 5)
      ).rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Unauthorized'
      })
    })

    it('should throw 401 when session has no user', async () => {
      mockGetAuthSession.mockResolvedValue({ user: null })

      const { requirePlanLimit } = await import('#layers/billing/server/utils/requirePlanLimit')

      await expect(
        requirePlanLimit({} as any, 'maxProjects', 5)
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

      const { requirePlanLimit } = await import('#layers/billing/server/utils/requirePlanLimit')

      await expect(
        requirePlanLimit({} as any, 'maxProjects', 5)
      ).rejects.toMatchObject({
        statusCode: 400,
        statusMessage: 'Bad Request'
      })
    })
  })

  describe('Limit Checks', () => {
    it('should throw 403 when limit exceeded', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'free', status: 'active' }
      })
      mockGetPlan.mockReturnValue({
        name: 'free',
        features: { maxProjects: 3 }
      })

      const { requirePlanLimit } = await import('#layers/billing/server/utils/requirePlanLimit')

      await expect(
        requirePlanLimit({} as any, 'maxProjects', 3) // At limit
      ).rejects.toMatchObject({
        statusCode: 403,
        statusMessage: 'Forbidden'
      })
    })

    it('should pass when under limit', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'free', status: 'active' }
      })
      mockGetPlan.mockReturnValue({
        name: 'free',
        features: { maxProjects: 3 }
      })

      const { requirePlanLimit } = await import('#layers/billing/server/utils/requirePlanLimit')

      const result = await requirePlanLimit({} as any, 'maxProjects', 2)
      expect(result.allowed).toBe(true)
      expect(result.remaining).toBe(1)
    })

    it('should allow unlimited (-1) limits', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'pro-monthly', status: 'active' }
      })
      mockGetPlan.mockReturnValue({
        name: 'pro-monthly',
        features: { maxProjects: -1 } // Unlimited
      })

      const { requirePlanLimit } = await import('#layers/billing/server/utils/requirePlanLimit')

      const result = await requirePlanLimit({} as any, 'maxProjects', 1000)
      expect(result.allowed).toBe(true)
    })
  })

  describe('checkPlanLimit (non-throwing)', () => {
    it('should return allowed: false when not authenticated', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const { checkPlanLimit } = await import('#layers/billing/server/utils/requirePlanLimit')

      const result = await checkPlanLimit({} as any, 'maxProjects', 5)
      
      expect(result.allowed).toBe(false)
      expect(result.reason).toContain('authenticated')
    })

    it('should return allowed: false when limit exceeded', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'free', status: 'active' }
      })
      mockGetPlan.mockReturnValue({
        name: 'free',
        features: { maxProjects: 3 }
      })

      const { checkPlanLimit } = await import('#layers/billing/server/utils/requirePlanLimit')

      const result = await checkPlanLimit({} as any, 'maxProjects', 5)
      
      expect(result.allowed).toBe(false)
      expect(result.maxAllowed).toBe(3)
      expect(result.currentUsage).toBe(5)
    })

    it('should return detailed limit info', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'free', status: 'active' }
      })
      mockGetPlan.mockReturnValue({
        name: 'free',
        features: { maxProjects: 3 }
      })

      const { checkPlanLimit } = await import('#layers/billing/server/utils/requirePlanLimit')

      const result = await checkPlanLimit({} as any, 'maxProjects', 1)
      
      expect(result.allowed).toBe(true)
      expect(result.planName).toBe('free')
      expect(result.limitKey).toBe('maxProjects')
      expect(result.maxAllowed).toBe(3)
      expect(result.currentUsage).toBe(1)
      expect(result.remaining).toBe(2)
    })
  })

  describe('getOrgLimits', () => {
    it('should throw 401 when not authenticated', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const { getOrgLimits } = await import('#layers/billing/server/utils/requirePlanLimit')

      await expect(
        getOrgLimits({} as any)
      ).rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Unauthorized'
      })
    })

    it('should return plan-specific limits with unlimited as string', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'pro-monthly', status: 'active' }
      })
      mockGetPlan.mockReturnValue({
        name: 'pro-monthly',
        features: { maxProjects: -1, maxUsers: -1, maxStorage: 10000 }
      })

      const { getOrgLimits } = await import('#layers/billing/server/utils/requirePlanLimit')

      const result = await getOrgLimits({} as any)
      
      expect(result.maxProjects.max).toBe('unlimited')
      expect(result.maxUsers.max).toBe('unlimited')
      expect(result.maxStorage.max).toBe(10000)
    })
  })
})
