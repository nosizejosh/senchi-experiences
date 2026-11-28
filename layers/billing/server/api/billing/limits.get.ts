/**
 * Get Plan Limits API
 * 
 * Returns the current organization's plan limits.
 */

import { getOrgLimits } from '../../utils/requirePlanLimit'

export default defineEventHandler(async (event) => {
  const limits = await getOrgLimits(event)
  
  return {
    success: true,
    limits
  }
})
