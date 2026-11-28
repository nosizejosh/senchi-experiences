/**
 * @fileoverview Check if an organization slug is available
 *
 * Public endpoint used during signup to validate slug uniqueness before
 * organization creation.
 */

import { eq } from 'drizzle-orm'
import { getAdminDB } from '../../utils/db-admin'
import * as schema from '../../database/schema'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const slug = query.slug as string | undefined

  if (!slug || typeof slug !== 'string') {
    throw createError({ statusCode: 400, message: 'Slug parameter is required' })
  }

  const trimmed = slug.trim().toLowerCase()

  const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
  if (!slugRegex.test(trimmed) || trimmed.length < 2) {
    return { slug: trimmed, isAvailable: false, reason: 'invalid', message: 'Slug must be 2+ characters, lowercase alphanumeric with hyphens' }
  }

  try {
    const db = getAdminDB()
    const existing = await db
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(eq(schema.organization.slug, trimmed))
      .limit(1)

    return {
      slug: trimmed,
      isAvailable: existing.length === 0,
      reason: existing.length === 0 ? null : 'taken',
      message: existing.length === 0 ? 'Slug is available' : 'This slug is already taken'
    }
  } catch {
    throw createError({ statusCode: 500, message: 'Failed to check slug availability' })
  }
})
