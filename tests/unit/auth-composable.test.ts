import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, ref } from 'vue'

// Mock the modules before importing
vi.mock('#app/nuxt', () => ({
  useRuntimeConfig: () => ({
    public: {
      paymentProviders: ['stripe', 'polar'],
      defaultPaymentProvider: 'polar',
      fallbackPaymentProviders: ['stripe'],
      payment: 'polar',
      appName: 'Test App',
      appEnv: 'test'
    }
  }),
  useRouter: () => ({
    push: vi.fn()
  })
}))

vi.mock('better-auth/vue', () => ({
  createAuthClient: vi.fn(() => ({
    $fetch: vi.fn(),
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    subscription: {
      list: vi.fn()
    },
    $ERROR_CODES: {
      INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
      USER_NOT_FOUND: 'USER_NOT_FOUND'
    }
  }))
}))

vi.mock('#layers/shared/app/providers', () => ({
  getProviderManager: vi.fn(() => ({
    hasConfiguredProviders: () => true,
    validateSubscription: vi.fn(),
    getConfigurationStatus: () => ({
      stripe: { configured: true, displayName: 'Stripe' },
      polar: { configured: true, displayName: 'Polar' }
    })
  })
}))

// Now import the modules
import { useAuth } from '#layers/auth/app/composables/useAuth'
import type { User } from '#layers/shared/app/types/user'
import type { SubscriptionState } from '#layers/shared/app/types/subscription'

describe('useAuth Composable', () => {
  let mockProviderManager: any
  let mockRouter: any

  beforeEach(() => {
    // Reset all mocks
    vi.clearAllMocks()
    
    // Create fresh Pinia instance
    setActivePinia(createPinia())
    
    // Get mocked instances
    const { getProviderManager } = await import('#layers/shared/app/providers')
    const { useRouter } = await import('#app/nuxt')
    
    mockProviderManager = getProviderManager()
    mockRouter = useRouter()
  })

  describe('Initial State', () => {
    it('should initialize with default state values', () => {
      const auth = useAuth()
      
      expect(auth.session.value).toBe(null)
      expect(auth.user.value).toBe(null)
      expect(auth.subscriptions.value).toEqual([])
      expect(auth.subscriptionState.value).toBe(null)
      expect(auth.subscriptionStatus.value).toBe('loading')
      expect(auth.validationError.value).toBe(null)
      expect(auth.validating.value).toBe(false)
      expect(auth.usedFallback.value).toBe(false)
    })

    it('should provide computed properties', () => {
      const auth = useAuth()
      
      expect(auth.loggedIn.value).toBe(false)
      expect(auth.hasValidSubscription.value).toBe(false)
      expect(auth.needsSubscription.value).toBe(false)
      expect(auth.hasSubscriptionError.value).toBe(false)
      expect(auth.activeSubscription.value).toBe(null)
      expect(auth.activeProvider.value).toBeUndefined()
    })
  })

  describe('Subscription Validation', () => {
    it('should validate subscription successfully', async () => {
      const mockUser: User = {
        id: 'user-123',
        email: 'test@example.com',
        name: 'Test User',
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        image: null,
        role: null,
        banReason: null,
        banned: null,
        banExpires: null,
        stripeCustomerId: 'cus_stripe_123',
        polarCustomerId: 'cus_polar_123'
      }

      const mockSubscriptionState: SubscriptionState = {
        isActive: true,
        tier: 'pro',
        provider: 'polar',
        status: 'active'
      }

      mockProviderManager.validateSubscription.mockResolvedValue({
        isValid: true,
        provider: 'polar',
        subscription: mockSubscriptionState,
        usedFallback: false
      })

      const auth = useAuth()
      
      // Call validateSubscription directly
      const result = await auth.validateSubscription(mockUser)
      
      expect(result.isValid).toBe(true)
      expect(result.provider).toBe('polar')
      expect(result.subscription).toBe(mockSubscriptionState)
      expect(result.usedFallback).toBe(false)
      
      expect(auth.subscriptionState.value).toBe(mockSubscriptionState)
      expect(auth.subscriptionStatus.value).toBe('valid')
      expect(auth.validationError.value).toBe(null)
      expect(auth.usedFallback.value).toBe(false)
    })

    it('should handle subscription validation failure', async () => {
      const mockUser: User = {
        id: 'user-123',
        email: 'test@example.com',
        name: 'Test User',
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        image: null,
        role: null,
        banReason: null,
        banned: null,
        banExpires: null,
        stripeCustomerId: 'cus_stripe_123',
        polarCustomerId: 'cus_polar_123'
      }

      mockProviderManager.validateSubscription.mockRejectedValue(
        new Error('SUBSCRIPTION_REQUIRED')
      )

      const auth = useAuth()
      
      // Mock signOut and router.push
      auth.signOut = vi.fn().mockResolvedValue(undefined)
      
      await expect(auth.validateSubscription(mockUser)).rejects.toThrow('SUBSCRIPTION_REQUIRED')
      
      expect(auth.subscriptionStatus.value).toBe('required')
      expect(auth.validationError.value).toBe('SUBSCRIPTION_REQUIRED')
      expect(auth.subscriptionState.value).toBe(null)
    })

    it('should use fallback provider when primary fails', async () => {
      const mockUser: User = {
        id: 'user-123',
        email: 'test@example.com',
        name: 'Test User',
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        image: null,
        role: null,
        banReason: null,
        banned: null,
        banExpires: null,
        stripeCustomerId: 'cus_stripe_123',
        polarCustomerId: 'cus_polar_123'
      }

      const mockSubscriptionState: SubscriptionState = {
        isActive: true,
        tier: 'pro',
        provider: 'stripe',
        status: 'active'
      }

      mockProviderManager.validateSubscription.mockResolvedValue({
        isValid: true,
        provider: 'stripe',
        subscription: mockSubscriptionState,
        usedFallback: true
      })

      const auth = useAuth()
      
      const result = await auth.validateSubscription(mockUser)
      
      expect(result.isValid).toBe(true)
      expect(result.provider).toBe('stripe')
      expect(result.usedFallback).toBe(true)
      
      expect(auth.usedFallback.value).toBe(true)
      expect(auth.activeProvider.value).toBe('stripe')
    })
  })

  describe('Computed Properties', () => {
    it('should compute subscription status correctly', () => {
      const auth = useAuth()
      
      // Test loading state
      auth.subscriptionStatus.value = 'loading'
      expect(auth.hasValidSubscription.value).toBe(false)
      expect(auth.needsSubscription.value).toBe(false)
      expect(auth.hasSubscriptionError.value).toBe(false)
      
      // Test valid state
      auth.subscriptionStatus.value = 'valid'
      expect(auth.hasValidSubscription.value).toBe(true)
      expect(auth.needsSubscription.value).toBe(false)
      expect(auth.hasSubscriptionError.value).toBe(false)
      
      // Test required state
      auth.subscriptionStatus.value = 'required'
      expect(auth.hasValidSubscription.value).toBe(false)
      expect(auth.needsSubscription.value).toBe(true)
      expect(auth.hasSubscriptionError.value).toBe(false)
      
      // Test error state
      auth.subscriptionStatus.value = 'error'
      expect(auth.hasValidSubscription.value).toBe(false)
      expect(auth.needsSubscription.value).toBe(false)
      expect(auth.hasSubscriptionError.value).toBe(true)
    })

    it('should provide provider status information', () => {
      const auth = useAuth()
      
      const providerStatus = auth.providerStatus.value
      
      expect(providerStatus).toHaveProperty('stripe')
      expect(providerStatus).toHaveProperty('polar')
      expect(providerStatus.stripe.configured).toBe(true)
      expect(providerStatus.polar.configured).toBe(true)
    })
  })

  describe('Backward Compatibility', () => {
    it('should maintain legacy computed properties', () => {
      const auth = useAuth()
      
      // These should work without errors
      expect(auth.loggedIn).toBeDefined()
      expect(auth.activeStripeSubscription).toBeDefined()
      expect(auth.activePolarSubscriptions).toBeDefined()
      expect(auth.payment).toBeDefined()
    })

    it('should provide payment config from runtime config', () => {
      const auth = useAuth()
      
      expect(auth.payment).toBe('polar')
    })
  })

  describe('Error Handling', () => {
    it('should handle no configured providers', async () => {
      mockProviderManager.hasConfiguredProviders.mockReturnValue(false)
      
      const mockUser: User = {
        id: 'user-123',
        email: 'test@example.com',
        name: 'Test User',
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        image: null,
        role: null,
        banReason: null,
        banned: null,
        banExpires: null,
        stripeCustomerId: null,
        polarCustomerId: null
      }

      const auth = useAuth()
      
      await expect(auth.validateSubscription(mockUser)).rejects.toThrow('No payment providers are configured')
    })
  })
})
