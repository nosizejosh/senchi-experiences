/**
 * Get all available subscription plans
 * Public endpoint - no authentication required
 */

import { getAllPlans } from '#layers/billing/server/utils/plans'

export default defineEventHandler(async () => {
  const plans = getAllPlans()
  
  return {
    success: true,
    data: plans
  }
})
