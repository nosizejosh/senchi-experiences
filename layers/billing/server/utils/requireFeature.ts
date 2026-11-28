/**
 * Feature-based access control middleware
 * Checks if user's plan includes a specific feature
 * 
 * Usage:
 * export default defineEventHandler(async (event) => {
 *   await requireFeature(event, 'apiAccess')
 *   // ... rest of handler
 * })
 */

import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { canAccessFeature } from '#layers/billing/server/utils/subscriptionManager'

export async function requireFeature(event: any, feature: string) {
  const session = await getAuthSession(event)
  
  if (!session || !session.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  
  const hasAccess = await canAccessFeature(session.user.id, feature)
  
  if (!hasAccess) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: `This feature requires a plan with ${feature}. Please upgrade your plan.`
    })
  }
}

