/**
 * RBAC Permissions - Layer 3 of Permission System
 * 
 * Defines access control statements and roles following Better Auth's
 * organization plugin pattern.
 * 
 * This file is used by both server and client to ensure consistent
 * permission checking.
 * 
 * @see https://www.better-auth.com/docs/plugins/organization#custom-permissions
 * @see rls-organizations-rbac-plan.md
 */

import { createAccessControl } from 'better-auth/plugins/access'
import { defaultStatements, adminAc, memberAc, ownerAc } from 'better-auth/plugins/organization/access'

/**
 * Access Control Statements
 * 
 * Defines all resources and their available actions.
 * Extend defaultStatements to keep Better Auth's built-in permissions.
 */
export const statement = {
  ...defaultStatements,
  
  // Project resource
  project: ['create', 'read', 'update', 'delete', 'share'],
  
  // File resource  
  file: ['create', 'read', 'update', 'delete', 'share'],
  
  // Billing resource (who can view/manage billing)
  billing: ['read', 'update'],
  
  // Settings resource
  settings: ['read', 'update'],
  
  // Audit log resource
  auditLog: ['read'],
  
  // API keys resource
  apiKey: ['create', 'read', 'delete'],
  
  // Team/member management (extends default)
  team: ['invite', 'remove', 'updateRole']
} as const

/**
 * Create the access controller with our statements
 */
export const ac = createAccessControl(statement)

/**
 * Role Definitions
 * 
 * Each role defines what permissions it has for each resource.
 * Roles inherit from Better Auth's default roles where applicable.
 */

// Owner: Full control over everything
export const owner = ac.newRole({
  ...ownerAc.statements,
  project: ['create', 'read', 'update', 'delete', 'share'],
  file: ['create', 'read', 'update', 'delete', 'share'],
  billing: ['read', 'update'],
  settings: ['read', 'update'],
  auditLog: ['read'],
  apiKey: ['create', 'read', 'delete'],
  team: ['invite', 'remove', 'updateRole']
})

// Admin: Full control except billing and some org settings
export const admin = ac.newRole({
  ...adminAc.statements,
  project: ['create', 'read', 'update', 'delete', 'share'],
  file: ['create', 'read', 'update', 'delete', 'share'],
  billing: ['read'], // Can view but not update billing
  settings: ['read', 'update'],
  auditLog: ['read'],
  apiKey: ['create', 'read', 'delete'],
  team: ['invite', 'remove', 'updateRole']
})

// Member: Can create and manage own resources
export const member = ac.newRole({
  ...memberAc.statements,
  project: ['create', 'read', 'update'], // Can't delete or share
  file: ['create', 'read', 'update'],
  billing: [], // No billing access
  settings: ['read'], // Can only view settings
  auditLog: [], // No audit log access
  apiKey: ['read'], // Can only view API keys
  team: [] // No team management
})

// Viewer: Read-only access
export const viewer = ac.newRole({
  project: ['read'],
  file: ['read'],
  billing: [],
  settings: ['read'],
  auditLog: [],
  apiKey: [],
  team: []
})

/**
 * All roles for export to Better Auth config
 */
export const roles = {
  owner,
  admin,
  member,
  viewer
}

/**
 * Role hierarchy for display and comparison
 */
export const ROLE_HIERARCHY = ['owner', 'admin', 'member', 'viewer'] as const
export type RoleName = typeof ROLE_HIERARCHY[number]

/**
 * Role metadata for UI display
 */
export const ROLE_METADATA: Record<RoleName, { label: string; description: string; color: string }> = {
  owner: {
    label: 'Owner',
    description: 'Full control over the organization',
    color: 'primary'
  },
  admin: {
    label: 'Admin',
    description: 'Can manage most settings and members',
    color: 'info'
  },
  member: {
    label: 'Member',
    description: 'Can create and manage own resources',
    color: 'success'
  },
  viewer: {
    label: 'Viewer',
    description: 'Read-only access',
    color: 'neutral'
  }
}

/**
 * Check if a role is at least as privileged as another
 */
export function isRoleAtLeast(userRole: string, requiredRole: RoleName): boolean {
  const userIndex = ROLE_HIERARCHY.indexOf(userRole as RoleName)
  const requiredIndex = ROLE_HIERARCHY.indexOf(requiredRole)
  
  if (userIndex === -1) return false
  
  // Lower index = higher privilege
  return userIndex <= requiredIndex
}

/**
 * Get the highest role from a comma-separated role string
 * (Better Auth stores multiple roles as comma-separated)
 */
export function getHighestRole(roleString: string): RoleName {
  const roles = roleString.split(',').map(r => r.trim())
  
  for (const role of ROLE_HIERARCHY) {
    if (roles.includes(role)) {
      return role
    }
  }
  
  return 'viewer' // Default to lowest
}
