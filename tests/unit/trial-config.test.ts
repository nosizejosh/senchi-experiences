import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

describe('Trial Config', () => {
  const originalEnv = process.env.NUXT_TRIAL_CONFIG

  beforeEach(() => {
    vi.resetModules()
    // Clear any cached config
    delete process.env.NUXT_TRIAL_CONFIG
  })

  afterEach(() => {
    // Restore original env
    if (originalEnv !== undefined) {
      process.env.NUXT_TRIAL_CONFIG = originalEnv
    } else {
      delete process.env.NUXT_TRIAL_CONFIG
    }
  })

  describe('getTrialConfig', () => {
    it('should return default config when no env var set', async () => {
      const { getTrialConfig, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      const config = getTrialConfig()

      expect(config.enabled).toBe(true)
      expect(config.defaultDays).toBe(14)
      expect(config.gracePeriodDays).toBe(7)
    })

    it('should parse JSON config from env var', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":false,"defaultDays":30,"gracePeriodDays":14}'

      const { getTrialConfig, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      const config = getTrialConfig()

      expect(config.enabled).toBe(false)
      expect(config.defaultDays).toBe(30)
      expect(config.gracePeriodDays).toBe(14)
    })

    it('should parse per-plan overrides', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14,"plans":{"pro-yearly":30,"enterprise":0}}'

      const { getTrialConfig, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      const config = getTrialConfig()

      expect(config.plans).toEqual({ 'pro-yearly': 30, 'enterprise': 0 })
    })

    it('should use defaults for missing fields', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":false}'

      const { getTrialConfig, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      const config = getTrialConfig()

      expect(config.enabled).toBe(false)
      expect(config.defaultDays).toBe(14) // default
      expect(config.gracePeriodDays).toBe(7) // default
    })

    it('should return defaults on invalid JSON', async () => {
      process.env.NUXT_TRIAL_CONFIG = 'not valid json'

      const { getTrialConfig, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      const config = getTrialConfig()

      expect(config.enabled).toBe(true)
      expect(config.defaultDays).toBe(14)
    })

    it('should cache config after first call', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":7}'

      const { getTrialConfig, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      const config1 = getTrialConfig()
      
      // Change env var
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":false,"defaultDays":30}'
      
      const config2 = getTrialConfig()

      // Should still return cached value
      expect(config2.defaultDays).toBe(7)
    })
  })

  describe('getTrialDaysForPlan', () => {
    it('should return 0 when trials disabled', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":false}'

      const { getTrialDaysForPlan, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(getTrialDaysForPlan('pro-monthly', 900)).toBe(0)
    })

    it('should return 0 for free plans (price = 0)', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14}'

      const { getTrialDaysForPlan, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(getTrialDaysForPlan('free', 0)).toBe(0)
    })

    it('should return defaultDays for paid plans', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14}'

      const { getTrialDaysForPlan, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(getTrialDaysForPlan('pro-monthly', 900)).toBe(14)
    })

    it('should return plan-specific override when set', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14,"plans":{"pro-yearly":30}}'

      const { getTrialDaysForPlan, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(getTrialDaysForPlan('pro-monthly', 900)).toBe(14) // default
      expect(getTrialDaysForPlan('pro-yearly', 8640)).toBe(30) // override
    })

    it('should return 0 for plan with override of 0', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14,"plans":{"enterprise":0}}'

      const { getTrialDaysForPlan, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(getTrialDaysForPlan('enterprise', 50000)).toBe(0)
    })
  })

  describe('planHasTrial', () => {
    it('should return true for paid plan with trial days > 0', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14}'

      const { planHasTrial, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(planHasTrial('pro-monthly', 900)).toBe(true)
    })

    it('should return false for free plan', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14}'

      const { planHasTrial, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(planHasTrial('free', 0)).toBe(false)
    })

    it('should return false when trials disabled', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":false}'

      const { planHasTrial, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(planHasTrial('pro-monthly', 900)).toBe(false)
    })

    it('should return false for plan with 0 days override', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14,"plans":{"enterprise":0}}'

      const { planHasTrial, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(planHasTrial('enterprise', 50000)).toBe(false)
    })
  })

  describe('getGracePeriodDays', () => {
    it('should return default grace period', async () => {
      const { getGracePeriodDays, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(getGracePeriodDays()).toBe(7)
    })

    it('should return custom grace period from config', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14,"gracePeriodDays":14}'

      const { getGracePeriodDays, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(getGracePeriodDays()).toBe(14)
    })
  })

  describe('areTrialsEnabled', () => {
    it('should return true by default', async () => {
      const { areTrialsEnabled, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(areTrialsEnabled()).toBe(true)
    })

    it('should return false when disabled', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":false}'

      const { areTrialsEnabled, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(areTrialsEnabled()).toBe(false)
    })
  })

  describe('Real-world scenarios', () => {
    it('scenario: standard SaaS with 14-day trial for all paid plans', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14}'

      const { getTrialDaysForPlan, planHasTrial, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(planHasTrial('free', 0)).toBe(false)
      expect(planHasTrial('pro-monthly', 900)).toBe(true)
      expect(planHasTrial('pro-yearly', 8640)).toBe(true)
      expect(getTrialDaysForPlan('pro-monthly', 900)).toBe(14)
      expect(getTrialDaysForPlan('pro-yearly', 8640)).toBe(14)
    })

    it('scenario: yearly plans get longer trial', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":14,"plans":{"pro-yearly":30}}'

      const { getTrialDaysForPlan, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(getTrialDaysForPlan('pro-monthly', 900)).toBe(14)
      expect(getTrialDaysForPlan('pro-yearly', 8640)).toBe(30)
    })

    it('scenario: only monthly plan gets trial', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":true,"defaultDays":0,"plans":{"pro-monthly":14}}'

      const { getTrialDaysForPlan, planHasTrial, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(planHasTrial('pro-monthly', 900)).toBe(true)
      expect(planHasTrial('pro-yearly', 8640)).toBe(false)
      expect(getTrialDaysForPlan('pro-monthly', 900)).toBe(14)
      expect(getTrialDaysForPlan('pro-yearly', 8640)).toBe(0)
    })

    it('scenario: no trials (direct purchase only)', async () => {
      process.env.NUXT_TRIAL_CONFIG = '{"enabled":false}'

      const { planHasTrial, areTrialsEnabled, clearTrialConfigCache } = await import('#layers/billing/server/utils/trialConfig')
      clearTrialConfigCache()

      expect(areTrialsEnabled()).toBe(false)
      expect(planHasTrial('pro-monthly', 900)).toBe(false)
      expect(planHasTrial('pro-yearly', 8640)).toBe(false)
    })
  })
})
