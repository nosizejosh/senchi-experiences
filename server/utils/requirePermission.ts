/**
 * Permission Middleware - Layer 3 of Permission System (RBAC)
 * 
 * Checks if the user has the required role/permission for an action.
 * Uses Better Auth's organization RBAC system.
 * 
 * @example
 * ```ts
 * // In an API route
 * export default defineEventHandler(async (event) => {
 *   await requirePermission(event, { project: ['delete'] })
 *   // ... rest of handler
 * })
 * ```
 * 
 * @see rls-organizations-rbac-plan.md
 */

import type { H3Event } from 'h3'
import { eq, and } from 'drizzle-orm'
import { getAuthSession } from './auth'
import { useDB } from './db'
import { member } from '../database/schema'
import type { statement, RoleName } from './permissions'
import { isRoleAtLeast, getHighestRole, owner, admin, member as memberRole, viewer, scout, isScoutRole, isTeamRole } from './permissions'

export type Resource = keyof typeof statement
export type PermissionCheck = Partial<Record<Resource, string[]>>

export interface PermissionCheckResult {
  allowed: boolean
  userId: string
  orgId: string
  role: string
  permissions: PermissionCheck
  reason?: string
}

/**
 * Require that the user has specific permissions in the active organization
 * Throws a 403 error if permission is denied
 * 
 * @param event - H3 event
 * @param permissions - Permissions to check (resource -> actions)
 * @returns Permission check result if allowed
 * @throws 401 if not authenticated
 * @throws 403 if permission denied
 */
export async function requirePermission(
  event: H3Event,
  permissions: PermissionCheck
): Promise<PermissionCheckResult> {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Authentication required'
    })
  }

  // Get active organization ID from session
  const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId

  if (!activeOrgId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'No active organization. Please select an organization.'
    })
  }

  // Get user's membership and role in the organization
  const db = await useDB()
  const membership = await db
    .select()
    .from(member)
    .where(
      and(
        eq(member.userId, session.user.id),
        eq(member.organizationId, activeOrgId)
      )
    )
    .limit(1)

  if (!membership.length) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'You are not a member of this organization'
    })
  }

  const userRole = membership[0].role
  // A role nobody has defined may do nothing (#1102, D441)
  if (!isTeamRole(userRole) && !isScoutRole(userRole)) throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: 'Your role isn\'t one this organisation uses' })
  const highestRole = getHighestRole(userRole)

  // Check each permission
  for (const [resource, actions] of Object.entries(permissions)) {
    if (!actions || actions.length === 0) continue

    for (const action of actions) {
      const hasPermission = checkRoleHasPermission(highestRole, resource as Resource, action)
      
      if (!hasPermission) {
        throw createError({
          statusCode: 403,
          statusMessage: 'Forbidden',
          message: `Permission denied: ${resource}.${action} requires higher privileges. Your role: ${highestRole}`
        })
      }
    }
  }

  return {
    allowed: true,
    userId: session.user.id,
    orgId: activeOrgId,
    role: userRole,
    permissions
  }
}

/**
 * Check if the user has specific permissions (non-throwing version)
 * Returns a result object instead of throwing
 * 
 * @param event - H3 event
 * @param permissions - Permissions to check
 * @returns Check result with allowed status and details
 */
export async function checkPermission(
  event: H3Event,
  permissions: PermissionCheck
): Promise<PermissionCheckResult> {
  try {
    const session = await getAuthSession(event)
    
    if (!session?.user) {
      return {
        allowed: false,
        userId: '',
        orgId: '',
        role: '',
        permissions,
        reason: 'Not authenticated'
      }
    }

    const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId

    if (!activeOrgId) {
      return {
        allowed: false,
        userId: session.user.id,
        orgId: '',
        role: '',
        permissions,
        reason: 'No active organization'
      }
    }

    const db = await useDB()
    const membership = await db
      .select()
      .from(member)
      .where(
        and(
          eq(member.userId, session.user.id),
          eq(member.organizationId, activeOrgId)
        )
      )
      .limit(1)

    if (!membership.length) {
      return {
        allowed: false,
        userId: session.user.id,
        orgId: activeOrgId,
        role: '',
        permissions,
        reason: 'Not a member of this organization'
      }
    }

    const userRole = membership[0].role
    if (!isTeamRole(userRole) && !isScoutRole(userRole)) return { allowed: false, userId: session.user.id, orgId: activeOrgId, role: userRole, permissions, reason: 'Unknown role' }
    const highestRole = getHighestRole(userRole)

    // Check each permission
    for (const [resource, actions] of Object.entries(permissions)) {
      if (!actions || actions.length === 0) continue

      for (const action of actions) {
        const hasPermission = checkRoleHasPermission(highestRole, resource as Resource, action)
        
        if (!hasPermission) {
          return {
            allowed: false,
            userId: session.user.id,
            orgId: activeOrgId,
            role: userRole,
            permissions,
            reason: `Missing permission: ${resource}.${action}`
          }
        }
      }
    }

    return {
      allowed: true,
      userId: session.user.id,
      orgId: activeOrgId,
      role: userRole,
      permissions
    }
  } catch (error) {
    return {
      allowed: false,
      userId: '',
      orgId: '',
      role: '',
      permissions,
      reason: error instanceof Error ? error.message : 'Unknown error'
    }
  }
}

/**
 * Require that the user has at least a specific role
 * 
 * @param event - H3 event
 * @param requiredRole - Minimum role required
 */
export async function requireRole(
  event: H3Event,
  requiredRole: RoleName
): Promise<{ userId: string; orgId: string; role: string }> {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Authentication required'
    })
  }

  const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId

  if (!activeOrgId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'No active organization'
    })
  }

  const db = await useDB()
  const membership = await db
    .select()
    .from(member)
    .where(
      and(
        eq(member.userId, session.user.id),
        eq(member.organizationId, activeOrgId)
      )
    )
    .limit(1)

  if (!membership.length) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Not a member of this organization'
    })
  }

  const userRole = membership[0].role
  
  if (!isRoleAtLeast(userRole, requiredRole)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: `This action requires ${requiredRole} role or higher. Your role: ${userRole}`
    })
  }

  return {
    userId: session.user.id,
    orgId: activeOrgId,
    role: userRole
  }
}

/**
 * Get user's role in the active organization
 */
export async function getUserRole(event: H3Event): Promise<{ role: string; orgId: string } | null> {
  const session = await getAuthSession(event)
  
  if (!session?.user) return null

  const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId
  if (!activeOrgId) return null

  const db = await useDB()
  const membership = await db
    .select()
    .from(member)
    .where(
      and(
        eq(member.userId, session.user.id),
        eq(member.organizationId, activeOrgId)
      )
    )
    .limit(1)

  if (!membership.length) return null

  return {
    role: membership[0].role,
    orgId: activeOrgId
  }
}

/**
 * Check if a role has a specific permission
 * This is a synchronous check based on our role definitions
 */
function checkRoleHasPermission(role: RoleName, resource: Resource, action: string): boolean {
  
  const roleMap: Record<RoleName, any> = {
    owner,
    admin,
    member: memberRole,
    viewer,
    scout
  }
  
  const roleDefinition = roleMap[role]
  if (!roleDefinition) return false
  
  // Get the role's permissions for this resource
  const rolePermissions = roleDefinition.statements?.[resource]
  if (!rolePermissions) return false
  
  return rolePermissions.includes(action)
}
