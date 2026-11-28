import { describe, it, expect } from 'vitest'
import { 
  PLANS, 
  getDefaultPlan, 
  getPlan, 
  getAllPlans, 
  getPlanByProductId, 
  isValidPlan,
  type PlanName 
} from '#layers/billing/server/utils/plans'

describe('Billing Plans', () => {
  describe('Plan Definitions', () => {
    it('should have all required plans defined', () => {
      expect(PLANS.free).toBeDefined()
      expect(PLANS['pro-monthly']).toBeDefined()
      expect(PLANS['pro-yearly']).toBeDefined()
    })

    it('should have correct free plan structure', () => {
      const freePlan = PLANS.free
      
      expect(freePlan.name).toBe('free')
      expect(freePlan.displayName).toBe('Free Plan')
      expect(freePlan.price).toBe(0)
      expect(freePlan.interval).toBe('lifetime')
      expect(freePlan.isDefault).toBe(true)
      expect(freePlan.features).toBeDefined()
      expect(freePlan.features.maxProjects).toBe(3)
      expect(freePlan.features.maxUsers).toBe(1)
      expect(freePlan.features.apiAccess).toBe(false)
    })

    it('should have correct pro-monthly plan structure', () => {
      const proPlan = PLANS['pro-monthly']
      
      expect(proPlan.name).toBe('pro-monthly')
      expect(proPlan.displayName).toBe('Pro Plan (Monthly)')
      expect(proPlan.price).toBe(900) // $9.00
      expect(proPlan.interval).toBe('month')
      expect(proPlan.isPopular).toBe(true)
      expect(proPlan.features.maxProjects).toBe(50)
      expect(proPlan.features.apiAccess).toBe(true)
      expect(proPlan.trial).toBeDefined()
      expect(proPlan.trial?.days).toBe(14)
    })

    it('should have correct pro-yearly plan with discount', () => {
      const yearlyPlan = PLANS['pro-yearly']
      
      expect(yearlyPlan.name).toBe('pro-yearly')
      expect(yearlyPlan.price).toBe(8640) // $86.40 (20% off)
      expect(yearlyPlan.interval).toBe('year')
      expect(yearlyPlan.features.maxProjects).toBe(50)
    })
  })

  describe('getDefaultPlan()', () => {
    it('should return free plan as default', () => {
      const defaultPlan = getDefaultPlan()
      expect(defaultPlan).toBe('free')
    })

    it('should return plan marked as default', () => {
      const defaultPlan = getDefaultPlan()
      const plan = getPlan(defaultPlan)
      expect(plan?.isDefault).toBe(true)
    })
  })

  describe('getPlan()', () => {
    it('should return plan by name', () => {
      const plan = getPlan('free')
      expect(plan).toBeDefined()
      expect(plan?.name).toBe('free')
    })

    it('should return null for invalid plan name', () => {
      const plan = getPlan('invalid-plan')
      expect(plan).toBeNull()
    })

    it('should return correct plan for all valid names', () => {
      expect(getPlan('free')?.name).toBe('free')
      expect(getPlan('pro-monthly')?.name).toBe('pro-monthly')
      expect(getPlan('pro-yearly')?.name).toBe('pro-yearly')
    })
  })

  describe('getAllPlans()', () => {
    it('should return all plans', () => {
      const plans = getAllPlans()
      expect(plans).toHaveLength(3)
    })

    it('should return plans sorted by sortOrder', () => {
      const plans = getAllPlans()
      expect(plans[0].name).toBe('free')
      expect(plans[1].name).toBe('pro-monthly')
      expect(plans[2].name).toBe('pro-yearly')
    })

    it('should return plans with all required fields', () => {
      const plans = getAllPlans()
      
      plans.forEach(plan => {
        expect(plan.name).toBeDefined()
        expect(plan.displayName).toBeDefined()
        expect(plan.price).toBeDefined()
        expect(plan.interval).toBeDefined()
        expect(plan.features).toBeDefined()
      })
    })
  })

  describe('getPlanByProductId()', () => {
    it('should return null when product ID not found', () => {
      const plan = getPlanByProductId('invalid-id', 'polar')
      expect(plan).toBeNull()
    })

    it('should return null when product ID is undefined', () => {
      const plan = getPlanByProductId('prod_123', 'polar')
      // Will be null because env vars are not set in test
      expect(plan).toBeNull()
    })

    it('should search by correct provider field', () => {
      // This would work if env vars were set
      const polarPlan = getPlanByProductId('test-polar-id', 'polar')
      const stripePlan = getPlanByProductId('test-stripe-id', 'stripe')
      
      // In test environment without env vars, both should be null
      expect(polarPlan).toBeNull()
      expect(stripePlan).toBeNull()
    })
  })

  describe('isValidPlan()', () => {
    it('should return true for valid plan names', () => {
      expect(isValidPlan('free')).toBe(true)
      expect(isValidPlan('pro-monthly')).toBe(true)
      expect(isValidPlan('pro-yearly')).toBe(true)
    })

    it('should return false for invalid plan names', () => {
      expect(isValidPlan('invalid')).toBe(false)
      expect(isValidPlan('enterprise')).toBe(false)
      expect(isValidPlan('')).toBe(false)
    })

    it('should be type-safe', () => {
      const planName = 'free'
      if (isValidPlan(planName)) {
        // TypeScript should recognize this as PlanName
        const plan = getPlan(planName)
        expect(plan).toBeDefined()
      }
    })
  })

  describe('Plan Features', () => {
    it('should have different features for free vs pro', () => {
      const freePlan = getPlan('free')
      const proPlan = getPlan('pro-monthly')
      
      expect(freePlan?.features.maxProjects).toBeLessThan(proPlan?.features.maxProjects || 0)
      expect(freePlan?.features.apiAccess).toBe(false)
      expect(proPlan?.features.apiAccess).toBe(true)
    })

    it('should have same features for monthly vs yearly pro', () => {
      const monthlyPlan = getPlan('pro-monthly')
      const yearlyPlan = getPlan('pro-yearly')
      
      expect(monthlyPlan?.features.maxProjects).toBe(yearlyPlan?.features.maxProjects)
      expect(monthlyPlan?.features.apiAccess).toBe(yearlyPlan?.features.apiAccess)
    })

    it('should have all expected feature keys', () => {
      const plan = getPlan('free')
      
      expect(plan?.features).toHaveProperty('maxProjects')
      expect(plan?.features).toHaveProperty('maxUsers')
      expect(plan?.features).toHaveProperty('maxStorage')
      expect(plan?.features).toHaveProperty('apiAccess')
      expect(plan?.features).toHaveProperty('prioritySupport')
      expect(plan?.features).toHaveProperty('customDomain')
      expect(plan?.features).toHaveProperty('advancedAnalytics')
    })
  })

  describe('Plan Pricing', () => {
    it('should have free plan at $0', () => {
      const plan = getPlan('free')
      expect(plan?.price).toBe(0)
    })

    it('should have yearly plan cheaper than 12x monthly', () => {
      const monthlyPlan = getPlan('pro-monthly')
      const yearlyPlan = getPlan('pro-yearly')
      
      const monthlyAnnual = (monthlyPlan?.price || 0) * 12
      const yearlyPrice = yearlyPlan?.price || 0
      
      expect(yearlyPrice).toBeLessThan(monthlyAnnual)
    })

    it('should have prices in cents', () => {
      const plans = getAllPlans()
      
      plans.forEach(plan => {
        // Prices should be whole numbers (cents)
        expect(Number.isInteger(plan.price)).toBe(true)
      })
    })
  })
})
