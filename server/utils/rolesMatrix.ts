/**
 * The role and permission matrix shown on Settings → Roles (H7, #338),
 * built from the same role definitions `requirePermission()` enforces.
 */
import { owner, admin, member, viewer, scout, statement, ROLE_METADATA, ROLE_HIERARCHY } from './permissions'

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
  team: 'Team Management',
  prospect: 'Prospects and packs'
}

const roleMap: Record<string, { statements?: Record<string, readonly string[]> }> = { owner, admin, member, viewer, scout }

export function rolesMatrix() {
  const resources = (Object.entries(statement) as [string, readonly string[]][]).map(([resource, actions]) => ({
    name: resource,
    label: RESOURCE_LABELS[resource] ?? resource,
    actions: [...actions],
    permissions: Object.fromEntries(
      ROLE_HIERARCHY.map(role => [
        role,
        roleMap[role]?.statements?.[resource] ?? []
      ])
    ) as Record<string, string[]>
  }))
  return { resources, roles: [...ROLE_HIERARCHY], metadata: ROLE_METADATA }
}
