import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock the auth session
const mockGetAuthSession = vi.fn()

vi.mock('#layers/billing/../../server/utils/auth', () => ({
  getAuthSession: mockGetAuthSession
}))

// Mock subscription manager
const mockGetUserPlanDetails = vi.fn()
const mockGetAllPlans = vi.fn()

vi.mock('#layers/billing/server/utils/subscriptionManager', () => ({
  getUserPlanDetails: mockGetUserPlanDetails
}))

vi.mock('#layers/billing/server/utils/plans', () => ({
  getAllPlans: mockGetAllPlans
}))

describe('Billing API Endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/billing/plans', () => {
    it('should return all available plans', async () => {
      const mockPlans = [
        {
          name: 'free',
          displayName: 'Free Plan',
          price: 0,
          features: { maxProjects: 3 }
        },
        {
          name: 'pro-monthly',
          displayName: 'Pro Plan (Monthly)',
          price: 900,
          features: { maxProjects: 50 }
        }
      ]

      mockGetAllPlans.mockReturnValue(mockPlans)

      // Import handler after mocks
      const handler = await import('#layers/billing/server/api/billing/plans.get')
      const result = await handler.default({} as any)

      expect(result).toEqual({
        success: true,
        data: mockPlans
      })
    })

    it('should be a public endpoint (no auth required)', async () => {
      mockGetAllPlans.mockReturnValue([])

      const handler = await import('#layers/billing/server/api/billing/plans.get')
      
      // Should not throw even without auth
      await expect(handler.default({} as any)).resolves.toBeDefined()
    })
  })

  describe('GET /api/billing/status', () => {
    it('should return user plan status when authenticated', async () => {
      const mockUser = {
        id: 'user-123',
        email: 'test@example.com'
      }

      const mockPlanDetails = {
        subscription: {
          id: 'sub-123',
          plan: 'pro-monthly',
          status: 'active'
        },
        plan: {
          name: 'pro-monthly',
          displayName: 'Pro Plan (Monthly)',
          price: 900
        },
        isActive: true,
        features: {
          maxProjects: 50,
          apiAccess: true
        }
      }

      mockGetAuthSession.mockResolvedValue({
        user: mockUser
      })

      mockGetUserPlanDetails.mockResolvedValue(mockPlanDetails)

      const handler = await import('#layers/billing/server/api/billing/status.get')
      const result = await handler.default({} as any)

      expect(result).toEqual({
        success: true,
        data: {
          isValid: true,
          subscription: mockPlanDetails.subscription,
          plan: mockPlanDetails.plan,
          features: mockPlanDetails.features
        }
      })
    })

    it('should return 401 when not authenticated', async () => {
      mockGetAuthSession.mockResolvedValue(null)

      const handler = await import('#layers/billing/server/api/billing/status.get')

      await expect(handler.default({} as any)).rejects.toMatchObject({
        statusCode: 401
      })
    })

    it('should return invalid status when no subscription found', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })

      mockGetUserPlanDetails.mockResolvedValue(null)

      const handler = await import('#layers/billing/server/api/billing/status.get')
      const result = await handler.default({} as any)

      expect(result).toEqual({
        success: true,
        data: {
          isValid: false,
          reason: 'No subscription found'
        }
      })
    })

    it('should return plan features in response', async () => {
      mockGetAuthSession.mockResolvedValue({
        user: { id: 'user-123' }
      })

      mockGetUserPlanDetails.mockResolvedValue({
        subscription: { plan: 'free', status: 'active' },
        plan: { name: 'free' },
        isActive: true,
        features: {
          maxProjects: 3,
          maxUsers: 1,
          apiAccess: false
        }
      })

      const handler = await import('#layers/billing/server/api/billing/status.get')
      const result = await handler.default({} as any)

      expect(result.data.features).toBeDefined()
      expect(result.data.features.maxProjects).toBe(3)
      expect(result.data.features.apiAccess).toBe(false)
    })
  })
})
