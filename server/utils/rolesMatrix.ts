/**
 * The role and permission matrix shown on Settings → Roles (H7, #338),
 * built from the same role definitions `requirePermission()` enforces.
 * It is the team's page: a scout isn't on it, and is looked after in System →
 * Scouts (#1102, D441).
 */
import { owner, admin, member, viewer, statement, ROLE_METADATA, TEAM_ROLES } from './permissions'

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

const roleMap: Record<string, { statements?: Record<string, readonly string[]> }> = { owner, admin, member, viewer }

export function rolesMatrix() {
  const resources = (Object.entries(statement) as [string, readonly string[]][]).filter(([resource]) => resource !== 'prospect').map(([resource, actions]) => ({
    name: resource,
    label: RESOURCE_LABELS[resource] ?? resource,
    actions: [...actions],
    permissions: Object.fromEntries(
      TEAM_ROLES.map(role => [
        role,
        roleMap[role]?.statements?.[resource] ?? []
      ])
    ) as Record<string, string[]>
  }))
  return { resources, roles: [...TEAM_ROLES], metadata: ROLE_METADATA }
}
