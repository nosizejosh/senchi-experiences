import type { Subscription } from '@better-auth/stripe'
import type { CustomerState } from '@polar-sh/sdk/models/components/customerstate.js'
import type {
  ClientOptions,
  InferSessionFromClient
} from 'better-auth/client'
import type { RouteLocationRaw } from 'vue-router'
import { stripeClient } from '@better-auth/stripe/client'
import { polarClient } from '@polar-sh/better-auth'
import { adminClient, inferAdditionalFields, organizationClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/vue'

export function useAuth() {
  const runtimeConfig = useRuntimeConfig()
  const headers = import.meta.server ? useRequestHeaders() : undefined
  const router = useRouter() // Get router at the top level
  const payment = runtimeConfig.public.defaultPaymentProvider
  
  // Fix: Use runtimeConfig.public.baseURL for server-side to avoid "Invalid URL" errors
  const baseURL = import.meta.server 
    ? (runtimeConfig.public.baseURL || 'http://localhost:3000')
    : useRequestURL().origin
  
  const client = createAuthClient({
    baseURL,
    fetchOptions: {
      headers
    },
    plugins: [
      inferAdditionalFields({
        user: {
          polarCustomerId: {
            type: 'string',
            required: false
          }
        }
      }),
      adminClient(),
      organizationClient(),
      polarClient(),
      stripeClient({
        subscription: true
      })
    ]
  })

  const session = useState<InferSessionFromClient<ClientOptions> | null>('auth:session', () => null)
  const user = useState<User | null>('auth:user', () => null)
  const subscriptions = useState<Subscription[]>('auth:subscriptions', () => [])
  const polarState = useState<CustomerState | null>('auth:polarState', () => null)
  const sessionFetching = import.meta.server ? ref(false) : useState('auth:sessionFetching', () => false)
  const subscriptionValidation = useState('auth:subscriptionValidation', () => ({
    hasValidSubscription: false,
    error: null as string | null,
    provider: 'stripe' as 'stripe' | 'polar',
    usedFallback: false,
    isSystemError: false
  }))

  const fetchSession = async () => {
    if (sessionFetching.value) {
      return
    }
    
    sessionFetching.value = true
    const { data } = await client.getSession()
    session.value = data?.session || null

    const userDefaults = {
      image: null,
      role: null,
      banReason: null,
      banned: null,
      banExpires: null,
      stripeCustomerId: null
    }
    user.value = data?.user
      ? Object.assign({}, userDefaults, data.user)
      : null
    subscriptions.value = []
    
    // Only fetch subscription data, don't validate here
    if (user.value) {
      try {
        if (payment == 'stripe') {
          const { data: subscriptionData } = await client.subscription.list()
          subscriptions.value = subscriptionData || []
        } else if (payment == 'polar') {
          const { data: customerState } = await client.customer.state()
          polarState.value = customerState
        }
      } catch (error) {
        // Log subscription fetch errors but don't fail
        const errorMessage = error instanceof Error ? error.message : 'Subscription fetch failed'
        console.warn('Subscription fetch error:', errorMessage)
        subscriptionValidation.value = {
          hasValidSubscription: false,
          error: errorMessage,
          provider: payment,
          usedFallback: false,
          isSystemError: true
        }
      }
    } else {
      // Reset validation state for non-authenticated users
      subscriptionValidation.value = {
        hasValidSubscription: false,
        error: null,
        provider: payment,
        usedFallback: false,
        isSystemError: false
      }
    }
    
    sessionFetching.value = false
    return data
  }

  // Validate subscription using provider manager
  const validateSubscription = async () => {
    if (!user.value) {
      return { isValid: false, reason: 'No authenticated user' }
    }

    let hasValidSubscription = false
    let subscriptionError = null
    let isSystemError = false
    let usedFallback = false

    try {
      if (payment === 'stripe') {
        hasValidSubscription = subscriptions.value.some(sub => 
          sub.status === 'active' || sub.status === 'trialing'
        )
      } else if (payment === 'polar') {
        hasValidSubscription = (polarState.value?.activeSubscriptions?.length || 0) > 0
      }
    } catch (error) {
      subscriptionError = error instanceof Error ? error.message : 'Subscription validation failed'
      
      // Detect system errors
      const errorMessage = subscriptionError.toLowerCase()
      isSystemError = errorMessage.includes('unauthorized') || 
                     errorMessage.includes('forbidden') ||
                     errorMessage.includes('api key') ||
                     errorMessage.includes('network') ||
                     errorMessage.includes('timeout') ||
                     errorMessage.includes('fetch')
      
      // Fallback logic for non-system errors
      if (payment === 'polar' && !isSystemError) {
        try {
          const { data: subscriptionData } = await client.subscription.list()
          subscriptions.value = subscriptionData || []
          hasValidSubscription = subscriptions.value.some(sub => 
            sub.status === 'active' || sub.status === 'trialing'
          )
          usedFallback = true
        } catch (fallbackError) {
          isSystemError = true
        }
      }
    }

    // Update validation state
    subscriptionValidation.value = {
      hasValidSubscription,
      error: subscriptionError,
      provider: payment,
      usedFallback,
      isSystemError
    }

    return {
      isValid: hasValidSubscription,
      error: subscriptionError,
      isSystemError,
      usedFallback
    }
  }

  if (import.meta.client) {
    client.$store.listen('$sessionSignal', async (signal) => {
      if (!signal)
        return
      await fetchSession()
    })
  }

  return {
    session,
    user,
    subscription: client.subscription,
    subscriptions,
    loggedIn: computed(() => !!session.value),
    activeStripeSubscription: computed(() => {
      return subscriptions.value.find(
        sub => sub.status === 'active' || sub.status === 'trialing'
      )
    }),
    activePolarSubscriptions: computed(() => {
      return polarState.value?.activeSubscriptions
    }),
    signIn: client.signIn,
    signUp: client.signUp,
    forgetPassword: (client as any).forgetPassword,
    resetPassword: client.resetPassword,
    sendVerificationEmail: client.sendVerificationEmail,
    organization: client.organization,
    errorCodes: client.$ERROR_CODES,
    async signOut({ redirectTo }: { redirectTo?: RouteLocationRaw } = {}) {
      await client.signOut({
        fetchOptions: {
          onSuccess: async () => {
            session.value = null
            user.value = null
            if (redirectTo) {
              await reloadNuxtApp({
                path: redirectTo.toString()
              })
            }
          }
        }
      })
    },
    fetchSession,
    validateSubscription,
    payment,
    client,
    subscriptionValidation: readonly(subscriptionValidation),
    hasValidSubscription: computed(() => subscriptionValidation.value.hasValidSubscription),
    subscriptionError: computed(() => subscriptionValidation.value.error),
    usedFallback: computed(() => subscriptionValidation.value.usedFallback),
    isSystemError: computed(() => subscriptionValidation.value.isSystemError)
  }
}
