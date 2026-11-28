/**
 * Process Expired Trials and Grace Periods
 * 
 * This endpoint should be called by a cron job (e.g., daily) to:
 * 1. Downgrade expired trials to free plan
 * 2. Downgrade past_due subscriptions after grace period
 * 
 * Security: Requires admin API key or internal call
 */

import { defineEventHandler, getHeader, createError } from 'h3'
import { processExpiredTrials, processExpiredGracePeriods } from '../../utils/trialManager'

export default defineEventHandler(async (event) => {
  // Verify this is an authorized call (cron job or admin)
  const authHeader = getHeader(event, 'authorization')
  const cronSecret = process.env.CRON_SECRET
  
  // Allow if:
  // 1. CRON_SECRET is set and matches
  // 2. Or in development mode
  const isDev = process.env.NODE_ENV === 'development'
  const isAuthorized = isDev || (cronSecret && authHeader === `Bearer ${cronSecret}`)
  
  if (!isAuthorized) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized - Invalid or missing CRON_SECRET'
    })
  }
  
  try {
    // Process expired trials
    const trialsResult = await processExpiredTrials()
    
    // Process expired grace periods
    const graceResult = await processExpiredGracePeriods()
    
    return {
      success: true,
      processed: {
        expiredTrials: trialsResult.processed,
        expiredGracePeriods: graceResult.processed
      },
      timestamp: new Date().toISOString()
    }
  } catch (error) {
    console.error('[process-expired] Error processing expired subscriptions:', error)
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to process expired subscriptions'
    })
  }
})
