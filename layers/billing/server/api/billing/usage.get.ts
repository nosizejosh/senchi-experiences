/**
 * Get Organization Usage API
 * 
 * Returns the current organization's resource usage with limits.
 * Used by the billing usage page to display usage bars.
 */

import { getOrgUsageWithLimits, getApproachingLimits, formatStorageSize } from '../../utils/usageTracker'

export default defineEventHandler(async (event) => {
  const usage = await getOrgUsageWithLimits(event)
  
  if (!usage) {
    return {
      success: false,
      error: 'Not authenticated or no active organization'
    }
  }

  const approaching = await getApproachingLimits(event)

  return {
    success: true,
    usage: {
      projects: {
        ...usage.projects,
        maxDisplay: usage.projects.max === -1 ? 'Unlimited' : usage.projects.max
      },
      members: {
        ...usage.members,
        maxDisplay: usage.members.max === -1 ? 'Unlimited' : usage.members.max
      },
      storage: {
        ...usage.storage,
        currentDisplay: formatStorageSize(usage.storage.current),
        maxDisplay: usage.storage.max === -1 ? 'Unlimited' : formatStorageSize(usage.storage.max)
      }
    },
    warnings: approaching.length > 0 ? {
      approaching,
      message: `You are approaching your ${approaching.join(', ')} limit(s). Consider upgrading your plan.`
    } : null
  }
})
