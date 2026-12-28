/**
 * Organization Helper Functions
 * 
 * Shared utilities for working with organizations in API endpoints
 */

import type { H3Event } from 'h3'
import { eq, and } from 'drizzle-orm'
import { getAuthSession, useServerAuth } from './auth'
import { useDB } from './db'
import { member } from '../database/schema'
import { onTheTeam } from './teamGate'

/**
 * Check org permission using Better Auth's native access control.
 * Throws 403 if the current user lacks the required permission.
 */
export async function checkOrgPermission(
  event: H3Event,
  permissions: Record<string, string[]>
): Promise<void> {
  let result: { success?: boolean } | undefined
  try {
    result = await (useServerAuth().api as any).hasPermission({
      headers: event.headers,
      body: { permissions }
    })
  } catch {
    // Better-Auth throws (e.g. no active organisation) instead of answering no;
    // refuse cleanly rather than leave an unhandled error (#74)
    result = undefined
  }
  if (!result?.success) {
    throw createError({ statusCode: 403, statusMessage: 'Insufficient permissions' })
  }
}

/**
 * Get the active organization ID for the current user
 * Falls back to user's first organization if not set in session.
 * Refuses (403) an active organization the user no longer belongs to.
 */
export async function getActiveOrgId(event: H3Event): Promise<string> {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  
  const db = await useDB(event)
  
  // Try to get active organization ID from session
  let activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId
  
  if (!activeOrgId) {
    // If no active org in session, get the first org the user is a member of
    const userMembership = await db
      .select({ organizationId: member.organizationId })
      .from(member)
      .where(and(eq(member.userId, session.user.id), onTheTeam))
      .limit(1)
    
    if (userMembership.length === 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'No organization found for user'
      })
    }
    
    activeOrgId = userMembership[0].organizationId
  } else {
    // The session keeps an organisation active after its member is removed,
    // so check membership every time (#265, #74)
    const [stillMember] = await db
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, activeOrgId), eq(member.userId, session.user.id), onTheTeam))
      .limit(1)
    if (!stillMember) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Not a member of this organization'
      })
    }
  }

  return activeOrgId
}

/**
 * Check if user has a specific role in the active organization
 */
export async function checkOrgRole(event: H3Event, allowedRoles: string[]): Promise<{ orgId: string, role: string }> {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  
  const orgId = await getActiveOrgId(event)
  const db = await useDB(event)
  
  const membership = await db
    .select({ role: member.role })
    .from(member)
    .where(
      and(
        eq(member.organizationId, orgId),
        eq(member.userId, session.user.id)
      )
    )
    .limit(1)
  
  if (membership.length === 0) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Not a member of this organization'
    })
  }
  
  const userRole = membership[0].role
  
  if (!allowedRoles.includes(userRole)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Insufficient permissions'
    })
  }
  
  return { orgId, role: userRole }
}
