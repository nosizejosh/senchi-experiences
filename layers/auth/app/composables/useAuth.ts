import type { ClientOptions, InferSessionFromClient } from 'better-auth/client'
import type { RouteLocationRaw } from 'vue-router'
import { adminClient, inferAdditionalFields, organizationClient, twoFactorClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/vue'

export function useAuth() {
  const runtimeConfig = useRuntimeConfig()
  const headers = import.meta.server ? useRequestHeaders() : undefined

  const baseURL = import.meta.server
    ? (runtimeConfig.public.baseURL || 'http://localhost:3000')
    : useRequestURL().origin

  const client = createAuthClient({
    baseURL,
    fetchOptions: { headers },
    plugins: [
      inferAdditionalFields({ user: {} }),
      adminClient(),
      organizationClient(),
      // Authenticator-app codes (#48, D61); the sign-in page sends people to
      // /signin/two-factor itself when the server asks for a code
      twoFactorClient()
    ]
  })

  const session = useState<InferSessionFromClient<ClientOptions> | null>('auth:session', () => null)
  const user = useState<User | null>('auth:user', () => null)
  const sessionFetching = import.meta.server ? ref(false) : useState('auth:sessionFetching', () => false)
  /**
   * Why the last session check got no answer (#126, D94): `rate_limited` (429)
   * or `unavailable` (any other failure). Then nobody knows whether the person
   * is signed in, so what was known stays as it was and the page middleware
   * asks them to try again instead of sending them to sign in.
   */
  const sessionError = useState<'rate_limited' | 'unavailable' | null>('auth:sessionError', () => null)

  const fetchSession = async () => {
    if (sessionFetching.value) return
    sessionFetching.value = true
    const { data, error } = await client.getSession().catch((e: unknown) => ({ data: null, error: { status: 0, message: String(e) } }))
    if (error) {
      sessionError.value = error.status === 429 ? 'rate_limited' : 'unavailable'
      sessionFetching.value = false
      return null
    }
    sessionError.value = null
    session.value = data?.session || null
    const defaults = { image: null, role: null, banReason: null, banned: null, banExpires: null, twoFactorEnabled: false }
    user.value = data?.user ? Object.assign({}, defaults, data.user) : null
    sessionFetching.value = false
    return data
  }

  if (import.meta.client) {
    client.$store.listen('$sessionSignal', async (signal) => {
      if (!signal) return
      await fetchSession()
    })
  }

  return {
    session,
    user,
    loggedIn: computed(() => !!session.value),
    sessionError,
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
            // What the host app kept on this phone goes with the sign-in (#66, D286; layers/booking/app/utils/hostStore.ts)
            if (import.meta.client && 'indexedDB' in window) indexedDB.deleteDatabase('senchi-host')
            if (redirectTo) await reloadNuxtApp({ path: redirectTo.toString() })
          }
        }
      })
    },
    fetchSession,
    client
  }
}
