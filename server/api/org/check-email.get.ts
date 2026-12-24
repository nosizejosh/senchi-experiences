/**
 * @fileoverview Check if an email is already registered
 *
 * Public endpoint used during signup to validate email uniqueness before
 * account creation, preventing duplicate registrations.
 */

import { eq } from 'drizzle-orm'
import { getAdminDB } from '../../utils/db-admin'
import * as schema from '../../database/schema'

import { clientIp } from '../../utils/rateLimit'
import { isTenantSignupEnabled } from '../../utils/tenantSignup'

export default defineEventHandler(async (event) => {
  // Tells a stranger whether an email has an account, so it only answers when
  // self sign-up is open (D27). The invitation page doesn't use it.
  if (!isTenantSignupEnabled()) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  // Open to strangers then, so not fast enough to go through a list (#68)
  if (!allowRequest(`check-email:${clientIp(event)}`, 20, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries. Wait a minute.' })
  const query = getQuery(event)
  const email = query.email as string | undefined

  if (!email || typeof email !== 'string') {
    throw createError({ statusCode: 400, message: 'Email parameter is required' })
  }

  const trimmed = email.trim().toLowerCase()

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!emailRegex.test(trimmed)) {
    return { email: trimmed, isAvailable: false, reason: 'invalid', message: 'Please enter a valid email format' }
  }

  try {
    const db = getAdminDB()
    const existing = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.email, trimmed))
      .limit(1)

    return {
      email: trimmed,
      isAvailable: existing.length === 0,
      reason: existing.length === 0 ? null : 'taken',
      message: existing.length === 0 ? 'Email is available' : 'This email is already registered'
    }
  } catch {
    throw createError({ statusCode: 500, message: 'Failed to check email availability' })
  }
})
