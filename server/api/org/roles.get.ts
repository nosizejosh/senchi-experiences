/**
 * Org Roles & Permissions Matrix API
 *
 * Returns the full role/permission matrix derived from the server-side
 * permissions config. Used by the tenant Settings > Roles page.
 */

import { getAuthSession } from '../../utils/auth'
import { owner, admin, member, viewer, statement, ROLE_METADATA, ROLE_HIERARCHY } from '../../utils/permissions'

const RESOURCE_LABELS: Record<string, string> = {
  organization: 'Organization',
  member: 'Members',
  invitation: 'Invitations',
  project: 'Projects',
  file: 'Files',
  billing: 'Billing',
  settings: 'Settings',
  auditLog: 'Audit Log',
  apiKey: 'API Keys',
  team: 'Team Management'
}

const roleMap: Record<string, any> = { owner, admin, member, viewer }

export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event)
  if (!session?.user) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  const resources = (Object.entries(statement) as [string, readonly string[]][]).map(([resource, actions]) => ({
    name: resource,
    label: RESOURCE_LABELS[resource] ?? resource,
    actions: [...actions],
    permissions: Object.fromEntries(
      ROLE_HIERARCHY.map(role => [
        role,
        (roleMap[role] as any)?.statements?.[resource] ?? []
      ])
    ) as Record<string, string[]>
  }))

  return {
    success: true,
    data: {
      resources,
      roles: [...ROLE_HIERARCHY],
      metadata: ROLE_METADATA
    }
  }
})
