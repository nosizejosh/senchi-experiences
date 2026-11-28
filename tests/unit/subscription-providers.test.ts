import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock the modules before importing
vi.mock('#app/nuxt', () => ({
  useRuntimeConfig: () => ({
    public: {
      payment: 'polar',
      defaultPaymentProvider: 'polar',
      fallbackPaymentProviders: ['stripe']
    }
  })
}))

vi.mock('better-auth/vue', () => ({
  createAuthClient: vi.fn(() => ({
    $fetch: vi.fn(),
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn()
  }))
}))

// Now import the modules
import { getProviderManager, resetProviderManager } from '#layers/shared/app/providers/index'
import type { User } from '#layers/shared/app/types/user'

describe('Provider Manager', () => {
  beforeEach(() => {
    resetProviderManager()
    vi.clearAllMocks()
  })

  describe('Provider Registration', () => {
    it('should register configured providers', () => {
      const manager = getProviderManager()
      const registry = manager.getRegistry()
      
      expect(Object.keys(registry.providers)).toContain('stripe')
      expect(Object.keys(registry.providers)).toContain('polar')
    })

    it('should set default provider from config', () => {
      const manager = getProviderManager()
      const registry = manager.getRegistry()
      
      expect(registry.defaultProvider).toBe('polar')
    })

    it('should set fallback providers from config', () => {
      const manager = getProviderManager()
      const registry = manager.getRegistry()
      
      expect(registry.fallbackProviders).toEqual(['stripe'])
    })
  })

  describe('Provider Retrieval', () => {
    it('should get provider by name', () => {
      const manager = getProviderManager()
      const stripeProvider = manager.getProvider('stripe')
      const polarProvider = manager.getProvider('polar')
      
      expect(stripeProvider).toBeTruthy()
      expect(stripeProvider?.name).toBe('stripe')
      expect(polarProvider).toBeTruthy()
      expect(polarProvider?.name).toBe('polar')
    })

    it('should return null for unknown provider', () => {
      const manager = getProviderManager()
      const unknownProvider = manager.getProvider('unknown')
      
      expect(unknownProvider).toBeNull()
    })

    it('should get default provider', () => {
      const manager = getProviderManager()
      const defaultProvider = manager.getDefaultProvider()
      
      expect(defaultProvider).toBeTruthy()
      expect(defaultProvider?.name).toBe('polar')
    })

    it('should get fallback providers', () => {
      const manager = getProviderManager()
      const fallbackProviders = manager.getFallbackProviders()
      
      expect(fallbackProviders).toHaveLength(1)
      expect(fallbackProviders[0].name).toBe('stripe')
    })
  })

  describe('Configuration Status', () => {
    it('should report configuration status', () => {
      const manager = getProviderManager()
      const status = manager.getConfigurationStatus()
      
      expect(status).toHaveProperty('stripe')
      expect(status).toHaveProperty('polar')
      expect(status.stripe).toHaveProperty('configured')
      expect(status.stripe).toHaveProperty('displayName')
    })

    it('should report if providers are configured', () => {
      const manager = getProviderManager()
      
      expect(manager.hasConfiguredProviders()).toBe(true)
    })
  })

  describe('Subscription Validation', () => {
    it('should validate subscription with default provider', async () => {
      const manager = getProviderManager()
      const mockUser: User = {
        id: 'user-123',
        email: 'test@example.com',
        name: 'Test User',
        emailVerified: true,
        image: null,
        role: null,
        banReason: null,
        banned: null,
        banExpires: null,
        stripeCustomerId: 'cus_stripe_123',
        polarCustomerId: 'cus_polar_123',
        createdAt: new Date(),
        updatedAt: new Date()
      }

      // Mock successful subscription validation
      const mockProvider = manager.getDefaultProvider()
      if (mockProvider) {
        vi.spyOn(mockProvider, 'getSubscriptionState').mockResolvedValue({
          isActive: true,
          tier: 'pro',
          provider: 'polar',
          status: 'active'
        })
        vi.spyOn(mockProvider, 'isActive').mockReturnValue(true)
      }

      const result = await manager.validateSubscription(mockUser)

      expect(result.isValid).toBe(true)
      expect(result.provider).toBe('polar')
      expect(result.usedFallback).toBe(false)
    })

    it('should use fallback provider when default fails', async () => {
      const manager = getProviderManager()
      const mockUser: User = {
        id: 'user-123',
        email: 'test@example.com',
        name: 'Test User',
        emailVerified: true,
        image: null,
        role: null,
        banReason: null,
        banned: null,
        banExpires: null,
        stripeCustomerId: 'cus_stripe_123',
        polarCustomerId: 'cus_polar_123',
        createdAt: new Date(),
        updatedAt: new Date()
      }

      // Mock default provider failure
      const mockDefaultProvider = manager.getDefaultProvider()
      if (mockDefaultProvider) {
        vi.spyOn(mockDefaultProvider, 'getSubscriptionState').mockRejectedValue(new Error('API Error'))
      }

      // Mock fallback provider success
      const mockFallbackProviders = manager.getFallbackProviders()
      if (mockFallbackProviders.length > 0) {
        vi.spyOn(mockFallbackProviders[0], 'getSubscriptionState').mockResolvedValue({
          isActive: true,
          tier: 'pro',
          provider: 'stripe',
          status: 'active'
        })
        vi.spyOn(mockFallbackProviders[0], 'isActive').mockReturnValue(true)
      }

      const result = await manager.validateSubscription(mockUser, { enableFallback: true })

      expect(result.isValid).toBe(true)
      expect(result.provider).toBe('stripe')
      expect(result.usedFallback).toBe(true)
    })

    it('should fail when all providers fail', async () => {
      const manager = getProviderManager()
      const mockUser: User = {
        id: 'user-123',
        email: 'test@example.com',
        name: 'Test User',
        emailVerified: true,
        image: null,
        role: null,
        banReason: null,
        banned: null,
        banExpires: null,
        stripeCustomerId: 'cus_stripe_123',
        polarCustomerId: 'cus_polar_123',
        createdAt: new Date(),
        updatedAt: new Date()
      }

      // Mock all providers to fail
      const mockDefaultProvider = manager.getDefaultProvider()
      const mockFallbackProviders = manager.getFallbackProviders()
      
      if (mockDefaultProvider) {
        vi.spyOn(mockDefaultProvider, 'getSubscriptionState').mockRejectedValue(new Error('API Error'))
      }
      
      mockFallbackProviders.forEach(provider => {
        vi.spyOn(provider, 'getSubscriptionState').mockRejectedValue(new Error('API Error'))
      })

      const result = await manager.validateSubscription(mockUser)

      expect(result.isValid).toBe(false)
      expect(result.error).toContain('API Error')
      expect(result.usedFallback).toBe(true)
    })
  })
})

describe('Individual Providers', () => {
  describe('StripeProvider', () => {
    it('should have correct provider info', () => {
      const { StripeProvider } = await import('#layers/shared/app/providers/StripeProvider')
      const provider = new StripeProvider()
      
      expect(provider.name).toBe('stripe')
      expect(provider.displayName).toBe('Stripe')
    })
  })

  describe('PolarProvider', () => {
    it('should have correct provider info', () => {
      const { PolarProvider } = await import('#layers/shared/app/providers/PolarProvider')
      const provider = new PolarProvider()
      
      expect(provider.name).toBe('polar')
      expect(provider.displayName).toBe('Polar')
    })
  })
})
