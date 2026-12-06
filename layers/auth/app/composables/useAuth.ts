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

  const fetchSession = async () => {
    if (sessionFetching.value) return
    sessionFetching.value = true
    const { data } = await client.getSession()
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
            if (redirectTo) await reloadNuxtApp({ path: redirectTo.toString() })
          }
        }
      })
    },
    fetchSession,
    client
  }
}
