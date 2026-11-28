import { vi } from 'vitest'

// Mock Nuxt composables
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

// Mock Better Auth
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

// Mock Better Auth types
vi.mock('better-auth/types', () => ({
  User: {
    id: 'string',
    email: 'string',
    name: 'string',
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date()
  }
}))

// Mock provider manager
vi.mock('#layers/shared/app/providers', () => ({
  getProviderManager: vi.fn(() => ({
    hasConfiguredProviders: () => true,
    validateSubscription: vi.fn(),
    getConfigurationStatus: () => ({
      stripe: { configured: true, displayName: 'Stripe' },
      polar: { configured: true, displayName: 'Polar' }
    })
  }))
}))

// Mock server utils
vi.mock('~/server/utils/auth', () => ({
  getAuthSession: vi.fn(() => ({
    user: {
      id: 'test-user-id',
      email: 'test@example.com',
      name: 'Test User',
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date()
    }
  }))
}))

// Global test utilities
;(global as any).defineEventHandler = vi.fn((handler) => handler)
;(global as any).getRequestURL = vi.fn(() => new URL('http://localhost:3000/test'))
;(global as any).createError = vi.fn((options) => ({
  ...options,
  name: 'Error'
}))
;(global as any).setHeader = vi.fn()
;(global as any).setResponseHeader = vi.fn()
;(global as any).setResponseStatus = vi.fn()
