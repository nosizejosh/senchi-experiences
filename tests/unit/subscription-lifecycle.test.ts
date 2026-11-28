import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock dependencies
vi.mock('#layers/billing/../../server/database/schema', () => ({
  subscription: {
    referenceId: 'reference_id',
    status: 'status',
    cancelAtPeriodEnd: 'cancel_at_period_end'
  }
}))

vi.mock('#layers/billing/../../server/utils/db', () => ({
  useDB: vi.fn()
}))

vi.mock('#layers/billing/server/utils/plans', () => ({
  getPlan: vi.fn(),
  isValidPlan: vi.fn()
}))

vi.mock('#layers/billing/server/utils/subscriptionManager', () => ({
  assignPlanToUser: vi.fn(),
  getUserSubscription: vi.fn()
}))

// Import mocked modules
import { useDB } from '#layers/billing/../../server/utils/db'
import { getPlan, isValidPlan } from '#layers/billing/server/utils/plans'
import { assignPlanToUser, getUserSubscription } from '#layers/billing/server/utils/subscriptionManager'

const mockUseDB = useDB as ReturnType<typeof vi.fn>
const mockGetPlan = getPlan as ReturnType<typeof vi.fn>
const mockIsValidPlan = isValidPlan as ReturnType<typeof vi.fn>
const mockAssignPlanToUser = assignPlanToUser as ReturnType<typeof vi.fn>
const mockGetUserSubscription = getUserSubscription as ReturnType<typeof vi.fn>

describe('Subscription Lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  describe('getChangeType', () => {
    it('should return "same" for identical plans', async () => {
      mockGetPlan.mockReturnValue({ price: 900 })

      const { getChangeType } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      expect(getChangeType('pro-monthly', 'pro-monthly')).toBe('same')
    })

    it('should return "upgrade" when moving to higher price plan', async () => {
      mockGetPlan
        .mockReturnValueOnce({ price: 0 }) // free
        .mockReturnValueOnce({ price: 900 }) // pro

      const { getChangeType } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      expect(getChangeType('free', 'pro-monthly')).toBe('upgrade')
    })

    it('should return "downgrade" when moving to lower price plan', async () => {
      mockGetPlan
        .mockReturnValueOnce({ price: 900 }) // pro
        .mockReturnValueOnce({ price: 0 }) // free

      const { getChangeType } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      expect(getChangeType('pro-monthly', 'free')).toBe('downgrade')
    })

    it('should return "same" for invalid plans', async () => {
      mockGetPlan.mockReturnValue(null)

      const { getChangeType } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      expect(getChangeType('invalid', 'also-invalid')).toBe('same')
    })
  })

  describe('handleUpgrade', () => {
    it('should return error for invalid plan', async () => {
      mockIsValidPlan.mockReturnValue(false)

      const { handleUpgrade } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleUpgrade('org-123', 'invalid-plan')

      expect(result.success).toBe(false)
      expect(result.error).toContain('Invalid plan')
    })

    it('should return error when not an upgrade', async () => {
      mockIsValidPlan.mockReturnValue(true)
      mockGetUserSubscription.mockResolvedValue({ plan: 'pro-monthly' })
      mockGetPlan
        .mockReturnValueOnce({ price: 900 }) // current
        .mockReturnValueOnce({ price: 0 }) // new (free)

      const { handleUpgrade } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleUpgrade('org-123', 'free')

      expect(result.success).toBe(false)
      expect(result.error).toContain('not an upgrade')
    })

    it('should upgrade successfully with immediate effect', async () => {
      mockIsValidPlan.mockReturnValue(true)
      mockGetUserSubscription.mockResolvedValue({ plan: 'free' })
      mockGetPlan
        .mockReturnValueOnce({ price: 0 }) // current (free)
        .mockReturnValueOnce({ price: 900 }) // new (pro)
      mockAssignPlanToUser.mockResolvedValue({})

      const { handleUpgrade } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleUpgrade('org-123', 'pro-monthly')

      expect(result.success).toBe(true)
      expect(result.changeType).toBe('upgrade')
      expect(result.effectiveImmediately).toBe(true)
      expect(mockAssignPlanToUser).toHaveBeenCalledWith(
        'org-123',
        'pro-monthly',
        expect.objectContaining({ status: 'active' })
      )
    })
  })

  describe('handleDowngrade', () => {
    it('should return error for invalid plan', async () => {
      mockIsValidPlan.mockReturnValue(false)

      const { handleDowngrade } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleDowngrade('org-123', 'invalid-plan')

      expect(result.success).toBe(false)
      expect(result.error).toContain('Invalid plan')
    })

    it('should return error when not a downgrade', async () => {
      mockIsValidPlan.mockReturnValue(true)
      mockGetUserSubscription.mockResolvedValue({ plan: 'free' })
      mockGetPlan
        .mockReturnValueOnce({ price: 0 }) // current (free)
        .mockReturnValueOnce({ price: 900 }) // new (pro)

      const { handleDowngrade } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleDowngrade('org-123', 'pro-monthly')

      expect(result.success).toBe(false)
      expect(result.error).toContain('not a downgrade')
    })

    it('should schedule downgrade for future date', async () => {
      mockIsValidPlan.mockReturnValue(true)
      mockGetUserSubscription.mockResolvedValue({ plan: 'pro-monthly' })
      mockGetPlan
        .mockReturnValueOnce({ price: 900 }) // current (pro)
        .mockReturnValueOnce({ price: 0 }) // new (free)

      const mockDb = {
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue({})
      }
      mockUseDB.mockResolvedValue(mockDb)

      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 30)

      const { handleDowngrade } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleDowngrade('org-123', 'free', { effectiveDate: futureDate })

      expect(result.success).toBe(true)
      expect(result.effectiveImmediately).toBe(false)
    })

    it('should downgrade immediately when no future date', async () => {
      mockIsValidPlan.mockReturnValue(true)
      mockGetUserSubscription.mockResolvedValue({ plan: 'pro-monthly' })
      mockGetPlan
        .mockReturnValueOnce({ price: 900 }) // current (pro)
        .mockReturnValueOnce({ price: 0 }) // new (free)
      mockAssignPlanToUser.mockResolvedValue({})

      const { handleDowngrade } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleDowngrade('org-123', 'free')

      expect(result.success).toBe(true)
      expect(result.effectiveImmediately).toBe(true)
      expect(mockAssignPlanToUser).toHaveBeenCalled()
    })
  })

  describe('handleCancellation', () => {
    it('should return failure when no subscription exists', async () => {
      mockGetUserSubscription.mockResolvedValue(null)

      const { handleCancellation } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleCancellation('org-123')

      expect(result.success).toBe(false)
    })

    it('should cancel at period end when specified', async () => {
      mockGetUserSubscription.mockResolvedValue({ plan: 'pro-monthly' })

      const mockDb = {
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue({})
      }
      mockUseDB.mockResolvedValue(mockDb)

      const periodEnd = new Date()
      periodEnd.setDate(periodEnd.getDate() + 30)

      const { handleCancellation } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleCancellation('org-123', {
        cancelAtPeriodEnd: true,
        periodEnd
      })

      expect(result.success).toBe(true)
      expect(result.accessUntil).toEqual(periodEnd)
    })

    it('should downgrade to free immediately when no period end', async () => {
      mockGetUserSubscription.mockResolvedValue({ plan: 'pro-monthly' })
      mockAssignPlanToUser.mockResolvedValue({})

      const { handleCancellation } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      const result = await handleCancellation('org-123')

      expect(result.success).toBe(true)
      expect(result.accessUntil).toBeNull()
      expect(mockAssignPlanToUser).toHaveBeenCalledWith(
        'org-123',
        'free',
        expect.objectContaining({ status: 'active' })
      )
    })
  })

  describe('handlePaymentFailure', () => {
    it('should set status to past_due', async () => {
      const mockDb = {
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue({})
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { handlePaymentFailure } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      await handlePaymentFailure('org-123')

      expect(mockDb.update).toHaveBeenCalled()
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'past_due' })
      )
    })
  })

  describe('handlePaymentSuccess', () => {
    it('should restore status to active', async () => {
      const mockDb = {
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue({})
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { handlePaymentSuccess } = await import('#layers/billing/server/utils/subscriptionLifecycle')
      await handlePaymentSuccess('org-123')

      expect(mockDb.update).toHaveBeenCalled()
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active' })
      )
    })
  })
})
