import { isTenantSignupEnabled } from '../../utils/tenantSignup'

/** GET /api/platform/signup — public: whether businesses can sign up themselves (D24). */
export default defineEventHandler(() => ({ tenantSignup: isTenantSignupEnabled() }))
