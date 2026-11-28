import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock dependencies
vi.mock('#layers/billing/../../server/database/schema', () => ({
  subscription: {
    referenceId: 'reference_id',
    status: 'status',
    trialEnd: 'trial_end',
    periodEnd: 'period_end'
  }
}))

vi.mock('#layers/billing/../../server/utils/db', () => ({
  useDB: vi.fn()
}))

vi.mock('#layers/billing/server/utils/plans', () => ({
  getPlan: vi.fn()
}))

vi.mock('#layers/billing/server/utils/subscriptionManager', () => ({
  assignPlanToUser: vi.fn()
}))

// Import mocked modules
import { useDB } from '#layers/billing/../../server/utils/db'
import { getPlan } from '#layers/billing/server/utils/plans'
import { assignPlanToUser } from '#layers/billing/server/utils/subscriptionManager'

const mockUseDB = useDB as ReturnType<typeof vi.fn>
const mockGetPlan = getPlan as ReturnType<typeof vi.fn>
const mockAssignPlanToUser = assignPlanToUser as ReturnType<typeof vi.fn>

describe('Trial Manager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  describe('getTrialStatus', () => {
    it('should return default status when no subscription exists', async () => {
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { getTrialStatus } = await import('#layers/billing/server/utils/trialManager')
      const result = await getTrialStatus('org-123')

      expect(result).toEqual({
        isTrialing: false,
        trialStart: null,
        trialEnd: null,
        daysRemaining: 0,
        isExpired: false,
        isInGracePeriod: false,
        gracePeriodEnd: null
      })
    })

    it('should return trialing status with days remaining', async () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 7) // 7 days from now

      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{
          status: 'trialing',
          trialStart: new Date(),
          trialEnd: futureDate,
          periodEnd: null
        }])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { getTrialStatus } = await import('#layers/billing/server/utils/trialManager')
      const result = await getTrialStatus('org-123')

      expect(result.isTrialing).toBe(true)
      expect(result.daysRemaining).toBeGreaterThanOrEqual(6)
      expect(result.daysRemaining).toBeLessThanOrEqual(8)
      expect(result.isExpired).toBe(false)
    })

    it('should return expired status when trial has ended', async () => {
      const pastDate = new Date()
      pastDate.setDate(pastDate.getDate() - 1) // 1 day ago

      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{
          status: 'trialing',
          trialStart: new Date(pastDate.getTime() - 14 * 24 * 60 * 60 * 1000),
          trialEnd: pastDate,
          periodEnd: null
        }])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { getTrialStatus } = await import('#layers/billing/server/utils/trialManager')
      const result = await getTrialStatus('org-123')

      expect(result.isTrialing).toBe(true)
      expect(result.daysRemaining).toBe(0)
      expect(result.isExpired).toBe(true)
    })

    it('should return grace period status for past_due subscriptions', async () => {
      const periodEnd = new Date()
      periodEnd.setDate(periodEnd.getDate() - 3) // Period ended 3 days ago

      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{
          status: 'past_due',
          trialStart: null,
          trialEnd: null,
          periodEnd: periodEnd
        }])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { getTrialStatus } = await import('#layers/billing/server/utils/trialManager')
      const result = await getTrialStatus('org-123')

      expect(result.isInGracePeriod).toBe(true)
      expect(result.gracePeriodEnd).not.toBeNull()
    })
  })

  describe('startTrial', () => {
    it('should return error for invalid plan', async () => {
      mockGetPlan.mockReturnValue(null)

      const { startTrial } = await import('#layers/billing/server/utils/trialManager')
      const result = await startTrial('org-123', 'invalid-plan')

      expect(result.success).toBe(false)
      expect(result.error).toContain('Invalid plan')
    })

    it('should return error for plan without trial', async () => {
      mockGetPlan.mockReturnValue({
        name: 'free',
        trial: null
      })

      const { startTrial } = await import('#layers/billing/server/utils/trialManager')
      const result = await startTrial('org-123', 'free')

      expect(result.success).toBe(false)
      expect(result.error).toContain('does not offer a trial')
    })

    it('should start trial successfully for plan with trial', async () => {
      mockGetPlan.mockReturnValue({
        name: 'pro-monthly',
        trial: { days: 14 }
      })
      mockAssignPlanToUser.mockResolvedValue({})

      const { startTrial } = await import('#layers/billing/server/utils/trialManager')
      const result = await startTrial('org-123', 'pro-monthly')

      expect(result.success).toBe(true)
      expect(result.trialEnd).not.toBeNull()
      expect(mockAssignPlanToUser).toHaveBeenCalledWith(
        'org-123',
        'pro-monthly',
        expect.objectContaining({
          status: 'trialing'
        })
      )
    })
  })

  describe('hasActiveAccess', () => {
    it('should return true for active status', async () => {
      const { hasActiveAccess } = await import('#layers/billing/server/utils/trialManager')
      expect(hasActiveAccess('active', null, null)).toBe(true)
    })

    it('should return true for trialing with future trial end', async () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 7)

      const { hasActiveAccess } = await import('#layers/billing/server/utils/trialManager')
      expect(hasActiveAccess('trialing', null, futureDate)).toBe(true)
    })

    it('should return false for trialing with past trial end', async () => {
      const pastDate = new Date()
      pastDate.setDate(pastDate.getDate() - 1)

      const { hasActiveAccess } = await import('#layers/billing/server/utils/trialManager')
      expect(hasActiveAccess('trialing', null, pastDate)).toBe(false)
    })

    it('should return true for past_due within grace period', async () => {
      const periodEnd = new Date()
      periodEnd.setDate(periodEnd.getDate() - 3) // 3 days ago, within 7-day grace

      const { hasActiveAccess } = await import('#layers/billing/server/utils/trialManager')
      expect(hasActiveAccess('past_due', periodEnd, null)).toBe(true)
    })

    it('should return false for past_due after grace period', async () => {
      const periodEnd = new Date()
      periodEnd.setDate(periodEnd.getDate() - 10) // 10 days ago, past 7-day grace

      const { hasActiveAccess } = await import('#layers/billing/server/utils/trialManager')
      expect(hasActiveAccess('past_due', periodEnd, null)).toBe(false)
    })

    it('should return true for canceled with future period end', async () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 7)

      const { hasActiveAccess } = await import('#layers/billing/server/utils/trialManager')
      expect(hasActiveAccess('canceled', futureDate, null)).toBe(true)
    })

    it('should return false for canceled with past period end', async () => {
      const pastDate = new Date()
      pastDate.setDate(pastDate.getDate() - 1)

      const { hasActiveAccess } = await import('#layers/billing/server/utils/trialManager')
      expect(hasActiveAccess('canceled', pastDate, null)).toBe(false)
    })

    it('should return false for incomplete status', async () => {
      const { hasActiveAccess } = await import('#layers/billing/server/utils/trialManager')
      expect(hasActiveAccess('incomplete', null, null)).toBe(false)
    })
  })
})
