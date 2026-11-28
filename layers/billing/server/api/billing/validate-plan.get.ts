/**
 * Validate Plan API
 * 
 * Validates if a plan name is valid and returns plan details.
 * Used by signup page to validate ?plan= URL parameter.
 */

import { isValidPlan, getPlan, getValidPlanNames } from '../../utils/plans'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const planName = query.plan as string | undefined

  if (!planName) {
    return {
      valid: false,
      error: 'No plan specified',
      validPlans: getValidPlanNames()
    }
  }

  if (!isValidPlan(planName)) {
    return {
      valid: false,
      error: `Invalid plan: "${planName}"`,
      validPlans: getValidPlanNames()
    }
  }

  const plan = getPlan(planName)

  return {
    valid: true,
    plan: {
      name: plan?.name,
      displayName: plan?.displayName,
      price: plan?.price,
      interval: plan?.interval
    }
  }
})
