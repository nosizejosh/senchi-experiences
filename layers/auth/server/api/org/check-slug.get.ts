/**
 * @fileoverview Check if an organization slug is available
 * 
 * This endpoint is used during signup to validate slug uniqueness.
 * It's a public endpoint (no auth required) to allow checking before account creation.
 */

import { eq } from 'drizzle-orm'
import { getAdminDB } from '../../../../../server/utils/db-admin'
import * as schema from '../../../../../server/database/schema'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const slug = query.slug as string | undefined

  if (!slug) {
    throw createError({
      statusCode: 400,
      message: 'Slug parameter is required'
    })
  }

  // Validate slug format
  const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
  if (!slugRegex.test(slug) || slug.length < 2 || slug.length > 50) {
    return {
      slug,
      isAvailable: false,
      reason: 'invalid_format',
      message: 'Slug must be 2-50 characters, lowercase alphanumeric with hyphens'
    }
  }

  // Reserved slugs that can't be used
  const reservedSlugs = [
    'admin', 'api', 'app', 'auth', 'billing', 'checkout', 'dashboard',
    'docs', 'help', 'host', 'in', 'login', 'logout', 'pricing', 'settings', 'signin',
    'signout', 'signup', 'support', 'system', 'upgrade', 'www'
  ]

  if (reservedSlugs.includes(slug)) {
    return {
      slug,
      isAvailable: false,
      reason: 'reserved',
      message: 'This slug is reserved'
    }
  }

  try {
    const adminDb = await getAdminDB()
    const existing = await adminDb
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(eq(schema.organization.slug, slug))
      .limit(1)

    return {
      slug,
      isAvailable: existing.length === 0,
      reason: existing.length === 0 ? null : 'taken',
      message: existing.length === 0 ? 'Slug is available' : 'This slug is already taken'
    }
  } catch (error) {
    console.error('Error checking slug availability:', error)
    throw createError({
      statusCode: 500,
      message: 'Failed to check slug availability'
    })
  }
})
