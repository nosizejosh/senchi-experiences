/**
 * Plan Definitions - Code-based plan configuration following Better Auth patterns
 * 
 * Plans are defined in code (not database) for:
 * - Type safety and IDE autocomplete
 * - Version control of plan changes
 * - Easy customization per deployment
 * - No migrations needed for plan updates
 * 
 * Trial configuration is managed via NUXT_TRIAL_CONFIG environment variable.
 * See trialConfig.ts for details.
 */

import { getTrialDaysForPlan, planHasTrial } from './trialConfig'

export interface PlanFeatures {
  maxProjects?: number
  maxUsers?: number
  maxStorage?: number // in MB
  apiAccess?: boolean
  prioritySupport?: boolean
  customDomain?: boolean
  advancedAnalytics?: boolean
  [key: string]: any // Allow custom features
}

export interface PlanDefinition {
  name: string
  displayName: string
  description: string
  price: number // in cents
  currency: string
  interval: 'month' | 'year' | 'lifetime'
  
  // Provider-specific product IDs
  polarProductId?: string
  stripePriceId?: string
  
  // Plan features and limits
  features: PlanFeatures
  
  // Trial configuration (computed from env config, not stored here)
  // Use getEffectiveTrialDays() to get actual trial days for a plan
  
  // Metadata
  isDefault?: boolean
  isPopular?: boolean
  sortOrder?: number
}

/**
 * Available subscription plans
 * Customize these based on your business model
 */
export const PLANS: Record<string, PlanDefinition> = {
  free: {
    name: 'free',
    displayName: 'Free Plan',
    description: 'Perfect for getting started',
    price: 0,
    currency: 'USD',
    interval: 'lifetime',
    features: {
      maxProjects: 3,
      maxUsers: 1,
      maxStorage: 100, // 100MB
      apiAccess: false,
      prioritySupport: false,
      customDomain: false,
      advancedAnalytics: false
    },
    isDefault: true,
    sortOrder: 0
  },
  
  'pro-monthly': {
    name: 'pro-monthly',
    displayName: 'Pro Plan (Monthly)',
    description: 'For professionals and growing teams',
    price: 900, // $9.00
    currency: 'USD',
    interval: 'month',
    polarProductId: process.env.NUXT_POLAR_PRODUCT_ID_PRO_MONTH,
    stripePriceId: process.env.NUXT_STRIPE_PRICE_ID_PRO_MONTH,
    features: {
      maxProjects: 50,
      maxUsers: 5,
      maxStorage: 10000, // 10GB
      apiAccess: true,
      prioritySupport: true,
      customDomain: true,
      advancedAnalytics: true
    },
    isPopular: true,
    sortOrder: 1
  },
  
  'pro-yearly': {
    name: 'pro-yearly',
    displayName: 'Pro Plan (Yearly)',
    description: 'Save 20% with annual billing',
    price: 8640, // $86.40 (20% off $108)
    currency: 'USD',
    interval: 'year',
    polarProductId: process.env.NUXT_POLAR_PRODUCT_ID_PRO_YEAR,
    stripePriceId: process.env.NUXT_STRIPE_PRICE_ID_PRO_YEAR,
    features: {
      maxProjects: 50,
      maxUsers: 5,
      maxStorage: 10000, // 10GB
      apiAccess: true,
      prioritySupport: true,
      customDomain: true,
      advancedAnalytics: true
    },
    sortOrder: 2
  }
} as const

export type PlanName = keyof typeof PLANS

/**
 * Get the default plan for new signups
 * Can be overridden via environment variable for different deployment scenarios
 * 
 * Examples:
 * - DEFAULT_SIGNUP_PLAN=free (standard freemium)
 * - DEFAULT_SIGNUP_PLAN=pro-monthly (beta access, enterprise deployment)
 */
export function getDefaultPlan(): PlanName {
  const envDefault = process.env.DEFAULT_SIGNUP_PLAN
  
  if (envDefault && envDefault in PLANS) {
    return envDefault as PlanName
  }
  
  // Fallback to the plan marked as default
  const defaultPlan = Object.entries(PLANS).find(([_, plan]) => plan.isDefault)
  return (defaultPlan?.[0] as PlanName) || 'free'
}

/**
 * Get plan definition by name
 */
export function getPlan(planName: string): PlanDefinition | null {
  return PLANS[planName] || null
}

/**
 * Get all available plans sorted by sortOrder
 */
export function getAllPlans(): PlanDefinition[] {
  return Object.values(PLANS).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
}

/**
 * Get plan by external product ID (Polar or Stripe)
 */
export function getPlanByProductId(productId: string, provider: 'polar' | 'stripe'): PlanDefinition | null {
  const field = provider === 'polar' ? 'polarProductId' : 'stripePriceId'
  
  return Object.values(PLANS).find(plan => plan[field] === productId) || null
}

/**
 * Check if a plan exists
 */
export function isValidPlan(planName: string): planName is PlanName {
  return planName in PLANS
}

/**
 * Get all valid plan names (for client-side validation)
 */
export function getValidPlanNames(): string[] {
  return Object.keys(PLANS)
}

/**
 * Get effective trial days for a plan (from env config)
 */
export function getEffectiveTrialDays(planName: string): number {
  const plan = getPlan(planName)
  if (!plan) return 0
  return getTrialDaysForPlan(planName, plan.price)
}

/**
 * Check if a plan offers a trial (from env config)
 */
export function planOffersTrial(planName: string): boolean {
  const plan = getPlan(planName)
  if (!plan) return false
  return planHasTrial(planName, plan.price)
}

/**
 * Get plan with computed trial info
 */
export function getPlanWithTrialInfo(planName: string): (PlanDefinition & { trial?: { days: number } }) | null {
  const plan = getPlan(planName)
  if (!plan) return null
  
  const trialDays = getTrialDaysForPlan(planName, plan.price)
  
  return {
    ...plan,
    trial: trialDays > 0 ? { days: trialDays } : undefined
  }
}
