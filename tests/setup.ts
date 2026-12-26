import { vi } from 'vitest'

// The smoke test's settings, still in the shell after a check was run, made tests of the code's
// defaults fail for no reason (#798). A test that needs a setting sets it itself, after this
for (const name of Object.keys(process.env)) if (name === 'PORT' || name.startsWith('NUXT_')) Reflect.deleteProperty(process.env, name)

// Mock Nuxt composables
vi.mock('#app/nuxt', () => ({
  useRuntimeConfig: () => ({
    public: {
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
const g = globalThis as Record<string, unknown>
g.defineEventHandler = vi.fn(<T>(handler: T) => handler)
g.getRequestURL = vi.fn(() => new URL('http://localhost:3000/test'))
g.createError = vi.fn((options: Record<string, unknown>) => ({
  ...options,
  name: 'Error'
}))
g.setHeader = vi.fn()
g.setResponseHeader = vi.fn()
g.setResponseStatus = vi.fn()
