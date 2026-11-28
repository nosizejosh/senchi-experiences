/**
 * Trial Configuration - Flexible trial settings via environment variables
 * 
 * Configure trials using the NUXT_TRIAL_CONFIG environment variable.
 * 
 * @example Simple: Enable trials with 14 days for all paid plans
 * NUXT_TRIAL_CONFIG={"enabled":true,"defaultDays":14}
 * 
 * @example Custom per-plan days
 * NUXT_TRIAL_CONFIG={"enabled":true,"defaultDays":14,"plans":{"pro-yearly":30}}
 * 
 * @example Disable trials entirely
 * NUXT_TRIAL_CONFIG={"enabled":false}
 * 
 * @example Only specific plans get trials
 * NUXT_TRIAL_CONFIG={"enabled":true,"defaultDays":0,"plans":{"pro-monthly":14}}
 */

export interface TrialConfig {
  /**
   * Master switch to enable/disable trials globally
   * @default true
   */
  enabled: boolean
  
  /**
   * Default trial days for all paid plans (price > 0)
   * Set to 0 to disable trials by default (then use `plans` for specific overrides)
   * @default 14
   */
  defaultDays: number
  
  /**
   * Per-plan trial day overrides
   * Keys are plan names, values are trial days (0 = no trial for that plan)
   * @example { "pro-monthly": 14, "pro-yearly": 30, "enterprise": 0 }
   */
  plans?: Record<string, number>
  
  /**
   * Grace period in days for failed payments before downgrade
   * @default 7
   */
  gracePeriodDays?: number
}

/**
 * Default trial configuration
 */
const DEFAULT_CONFIG: TrialConfig = {
  enabled: true,
  defaultDays: 14,
  gracePeriodDays: 7
}

let cachedConfig: TrialConfig | null = null

/**
 * Parse and validate trial configuration from environment
 */
export function getTrialConfig(): TrialConfig {
  if (cachedConfig) {
    return cachedConfig
  }
  
  const envConfig = process.env.NUXT_TRIAL_CONFIG
  
  if (!envConfig) {
    cachedConfig = DEFAULT_CONFIG
    return cachedConfig
  }
  
  try {
    const parsed = JSON.parse(envConfig) as Partial<TrialConfig>
    
    cachedConfig = {
      enabled: parsed.enabled ?? DEFAULT_CONFIG.enabled,
      defaultDays: parsed.defaultDays ?? DEFAULT_CONFIG.defaultDays,
      plans: parsed.plans,
      gracePeriodDays: parsed.gracePeriodDays ?? DEFAULT_CONFIG.gracePeriodDays
    }
    
    console.log('[trialConfig] Loaded trial configuration:', {
      enabled: cachedConfig.enabled,
      defaultDays: cachedConfig.defaultDays,
      customPlans: Object.keys(cachedConfig.plans || {}),
      gracePeriodDays: cachedConfig.gracePeriodDays
    })
    
    return cachedConfig
  } catch (error) {
    console.error('[trialConfig] Failed to parse NUXT_TRIAL_CONFIG, using defaults:', error)
    cachedConfig = DEFAULT_CONFIG
    return cachedConfig
  }
}

/**
 * Get trial days for a specific plan
 * 
 * Logic:
 * 1. If trials are disabled globally, return 0
 * 2. If plan has a specific override in config, use that
 * 3. Otherwise, use defaultDays for paid plans (price > 0)
 * 4. Free plans (price = 0) never get trials
 */
export function getTrialDaysForPlan(planName: string, planPrice: number): number {
  const config = getTrialConfig()
  
  // Trials disabled globally
  if (!config.enabled) {
    return 0
  }
  
  // Free plans don't get trials
  if (planPrice === 0) {
    return 0
  }
  
  // Check for plan-specific override
  if (config.plans && planName in config.plans) {
    return config.plans[planName]
  }
  
  // Use default for paid plans
  return config.defaultDays
}

/**
 * Check if a plan offers a trial
 */
export function planHasTrial(planName: string, planPrice: number): boolean {
  return getTrialDaysForPlan(planName, planPrice) > 0
}

/**
 * Get grace period days from config
 */
export function getGracePeriodDays(): number {
  return getTrialConfig().gracePeriodDays ?? 7
}

/**
 * Check if trials are enabled globally
 */
export function areTrialsEnabled(): boolean {
  return getTrialConfig().enabled
}

/**
 * Clear cached config (useful for testing)
 */
export function clearTrialConfigCache(): void {
  cachedConfig = null
}
