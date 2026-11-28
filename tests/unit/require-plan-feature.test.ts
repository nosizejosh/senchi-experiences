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
  getPlan: vi.fn(),
  planHasFeature: vi.fn()
}))

// Import after mocks
import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { getUserPlanDetails } from '#layers/billing/server/utils/subscriptionManager'
import { getPlan, planHasFeature } from '#layers/billing/server/utils/plans'

// Cast to mocked functions
const mockGetAuthSession = getAuthSession as ReturnType<typeof vi.fn>
const mockGetUserPlanDetails = getUserPlanDetails as ReturnType<typeof vi.fn>
const mockGetPlan = getPlan as ReturnType<typeof vi.fn>
const mockPlanHasFeature = planHasFeature as ReturnType<typeof vi.fn>

describe('requirePlanFeature Middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Authentication Checks', () => {
    it('should throw 401 when no session', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const { requirePlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      await expect(
        requirePlanFeature({} as any, 'api_access')
      ).rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Unauthorized'
      })
    })

    it('should throw 401 when session has no user', async () => {
      mockGetAuthSession.mockResolvedValue({ user: null })

      const { requirePlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      await expect(
        requirePlanFeature({} as any, 'api_access')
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

      const { requirePlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      await expect(
        requirePlanFeature({} as any, 'api_access')
      ).rejects.toMatchObject({
        statusCode: 400,
        statusMessage: 'Bad Request'
      })
    })
  })

  describe('Subscription Status Checks', () => {
    it('should throw 402 when subscription is canceled', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'pro-monthly', status: 'canceled' }
      })

      const { requirePlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      await expect(
        requirePlanFeature({} as any, 'api_access')
      ).rejects.toMatchObject({
        statusCode: 402,
        statusMessage: 'Payment Required'
      })
    })

    it('should allow trialing subscriptions', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'pro-monthly', status: 'trialing' }
      })
      mockPlanHasFeature.mockReturnValue(true)

      const { requirePlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      const result = await requirePlanFeature({} as any, 'api_access')
      expect(result.allowed).toBe(true)
    })
  })

  describe('Feature Checks', () => {
    it('should throw 403 when plan does not include feature', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'free', status: 'active' }
      })
      mockPlanHasFeature.mockReturnValue(false)

      const { requirePlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      await expect(
        requirePlanFeature({} as any, 'api_access')
      ).rejects.toMatchObject({
        statusCode: 403,
        statusMessage: 'Forbidden'
      })
    })

    it('should pass when plan includes feature', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'pro-monthly', status: 'active' }
      })
      mockPlanHasFeature.mockReturnValue(true)

      const { requirePlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      const result = await requirePlanFeature({} as any, 'api_access')
      expect(result.allowed).toBe(true)
      expect(result.planName).toBe('pro-monthly')
    })
  })

  describe('checkPlanFeature (non-throwing)', () => {
    it('should return allowed: false when not authenticated', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const { checkPlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      const result = await checkPlanFeature({} as any, 'api_access')
      
      expect(result.allowed).toBe(false)
      expect(result.reason).toContain('authenticated')
    })

    it('should return allowed: false when feature not included', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'free', status: 'active' }
      })
      mockPlanHasFeature.mockReturnValue(false)

      const { checkPlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      const result = await checkPlanFeature({} as any, 'api_access')
      
      expect(result.allowed).toBe(false)
      expect(result.planName).toBe('free')
    })

    it('should return allowed: true when feature included', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'pro-monthly', status: 'active' }
      })
      mockPlanHasFeature.mockReturnValue(true)

      const { checkPlanFeature } = await import('#layers/billing/server/utils/requirePlanFeature')

      const result = await checkPlanFeature({} as any, 'api_access')
      
      expect(result.allowed).toBe(true)
      expect(result.planName).toBe('pro-monthly')
    })
  })
})
