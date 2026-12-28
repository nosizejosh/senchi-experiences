/**
 * Composable for checking user permissions in the current organization
 * 
 * This composable provides reactive access to the user's role and permissions
 * in the active organization.
 * 
 * Usage:
 * ```typescript
 * const { hasPermission, role, isOwner, isAdmin } = usePermissions()
 * 
 * // Check specific permission
 * if (hasPermission('project', 'delete')) { ... }
 * 
 * // Check role level
 * if (isAdmin.value) { ... }
 * ```
 */

import { computed, ref, watch } from 'vue'
import { useAuth } from './useAuth'

// Role hierarchy (lower index = higher privilege)
const ROLE_HIERARCHY = ['owner', 'admin', 'member', 'viewer', 'scout'] as const
type RoleName = typeof ROLE_HIERARCHY[number]

// Permission definitions matching server-side
const ROLE_PERMISSIONS: Record<RoleName, Record<string, string[]>> = {
  owner: {
    organization: ['update', 'delete'],
    member: ['create', 'update', 'delete'],
    invitation: ['create', 'cancel'],
    project: ['create', 'read', 'update', 'delete', 'share'],
    file: ['create', 'read', 'update', 'delete', 'share'],
    billing: ['read', 'update'],
    settings: ['read', 'update'],
    auditLog: ['read'],
    apiKey: ['create', 'read', 'delete'],
    team: ['invite', 'remove', 'updateRole']
  },
  admin: {
    organization: ['update'],
    member: ['create', 'update', 'delete'],
    invitation: ['create', 'cancel'],
    project: ['create', 'read', 'update', 'delete', 'share'],
    file: ['create', 'read', 'update', 'delete', 'share'],
    billing: ['read'],
    settings: ['read', 'update'],
    auditLog: ['read'],
    apiKey: ['create', 'read', 'delete'],
    team: ['invite', 'remove', 'updateRole']
  },
  member: {
    project: ['create', 'read', 'update'],
    file: ['create', 'read', 'update'],
    settings: ['read'],
    apiKey: ['read']
  },
  viewer: {
    project: ['read'],
    file: ['read'],
    settings: ['read']
  },
  // Finds partners in the field (#1102, D441): their own prospects and packs, nothing else
  scout: {
    prospect: ['create', 'read', 'update']
  }
}

export function usePermissions() {
  const { client, loggedIn } = useAuth()
  
  // Get active organization
  const activeOrgQuery = client.useActiveOrganization()
  
  // State
  const userRole = ref<string>('')
  const loading = ref(false)
  const error = ref<string | null>(null)

  /**
   * Fetch user's role in the current organization
   */
  async function fetchRole() {
    const orgId = activeOrgQuery.value?.data?.id
    
    if (!loggedIn.value || !orgId) {
      userRole.value = ''
      return
    }

    loading.value = true
    error.value = null

    try {
      // Use Better Auth's organization member list to get current user's role
      const members = await client.organization.listMembers({
        organizationId: orgId
      })
      
      // Find current user's membership
      const session = await client.getSession()
      const userId = session?.data?.user?.id
      
      if (userId && members?.data) {
        const membership = members.data.find((m: any) => m.userId === userId)
        userRole.value = membership?.role || ''
      }
    } catch (err) {
      console.error('Failed to fetch user role:', err)
      error.value = err instanceof Error ? err.message : 'Failed to fetch role'
      userRole.value = ''
    } finally {
      loading.value = false
    }
  }

  // Refetch when organization changes
  watch(
    () => activeOrgQuery.value?.data?.id,
    () => {
      fetchRole()
    },
    { immediate: true }
  )

  /**
   * Get the highest role from a comma-separated role string
   */
  function getHighestRole(roleString: string): RoleName {
    const roles = roleString.split(',').map(r => r.trim())
    
    for (const role of ROLE_HIERARCHY) {
      if (roles.includes(role)) {
        return role
      }
    }
    
    return 'viewer'
  }

  /**
   * Check if user has a specific permission
   */
  function hasPermission(resource: string, action: string): boolean {
    if (!userRole.value) return false
    
    const highestRole = getHighestRole(userRole.value)
    const rolePerms = ROLE_PERMISSIONS[highestRole]
    
    if (!rolePerms) return false
    
    const resourcePerms = rolePerms[resource]
    if (!resourcePerms) return false
    
    return resourcePerms.includes(action)
  }

  /**
   * Check if user has at least a specific role level
   */
  function hasRole(requiredRole: RoleName): boolean {
    if (!userRole.value) return false
    
    const highestRole = getHighestRole(userRole.value)
    const userIndex = ROLE_HIERARCHY.indexOf(highestRole)
    const requiredIndex = ROLE_HIERARCHY.indexOf(requiredRole)
    
    if (userIndex === -1) return false
    
    // Lower index = higher privilege
    return userIndex <= requiredIndex
  }

  /**
   * Check multiple permissions at once
   */
  function hasAllPermissions(permissions: Record<string, string[]>): boolean {
    for (const [resource, actions] of Object.entries(permissions)) {
      for (const action of actions) {
        if (!hasPermission(resource, action)) {
          return false
        }
      }
    }
    return true
  }

  /**
   * Check if user has any of the specified permissions
   */
  function hasAnyPermission(permissions: Record<string, string[]>): boolean {
    for (const [resource, actions] of Object.entries(permissions)) {
      for (const action of actions) {
        if (hasPermission(resource, action)) {
          return true
        }
      }
    }
    return false
  }

  // Computed properties
  const role = computed(() => userRole.value ? getHighestRole(userRole.value) : null)
  
  const isOwner = computed(() => hasRole('owner'))
  const isAdmin = computed(() => hasRole('admin'))
  const isMember = computed(() => hasRole('member'))
  const isViewer = computed(() => hasRole('viewer'))
  
  const canManageOrg = computed(() => hasPermission('organization', 'update'))
  const canDeleteOrg = computed(() => hasPermission('organization', 'delete'))
  const canManageMembers = computed(() => hasPermission('member', 'create'))
  const canManageBilling = computed(() => hasPermission('billing', 'update'))
  const canViewBilling = computed(() => hasPermission('billing', 'read'))
  const canViewAuditLog = computed(() => hasPermission('auditLog', 'read'))

  return {
    // State
    userRole,
    loading,
    error,
    
    // Computed
    role,
    isOwner,
    isAdmin,
    isMember,
    isViewer,
    canManageOrg,
    canDeleteOrg,
    canManageMembers,
    canManageBilling,
    canViewBilling,
    canViewAuditLog,
    
    // Methods
    hasPermission,
    hasRole,
    hasAllPermissions,
    hasAnyPermission,
    fetchRole
  }
}
