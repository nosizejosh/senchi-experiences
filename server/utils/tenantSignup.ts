/**
 * Tenant self sign-up switch (D24).
 *
 * Off by default: tenants join by invitation from 82Brands. Set the Railway
 * variable NUXT_TENANT_SIGNUP_ENABLED=true to let any business sign up and
 * apply to sell, with no code change; 82Brands reviews each one (#68, D291). Read at request time, so a
 * variable change applies after Railway's automatic restart.
 */
export function isTenantSignupEnabled(): boolean {
  return (process.env.NUXT_TENANT_SIGNUP_ENABLED || '').trim().toLowerCase() === 'true'
}

/** Super-admin emails may always sign up: the bootstrap creates the first one. */
export function isSuperAdminEmail(email: string | undefined | null): boolean {
  if (!email) return false
  const list = (process.env.NUXT_SUPER_ADMIN_EMAILS || '')
    .split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
  return list.includes(email.trim().toLowerCase())
}

/** Google sign-in is offered only when both Railway variables are set (D27). */
export function isGoogleSignInConfigured(): boolean {
  return !!(process.env.NUXT_GOOGLE_CLIENT_ID && process.env.NUXT_GOOGLE_CLIENT_SECRET)
}
