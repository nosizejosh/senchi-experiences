import { and, eq, or, sql } from 'drizzle-orm'
import { member, organization } from '../database/schema'
import { getAdminDB } from './db-admin'
import { isTeamRole, TEAM_ROLES } from './permissions'

/**
 * Who counts as one of an organisation's own people (#1102, D441), for the
 * queries that read `member` themselves. A scout, or a role nobody has
 * defined, doesn't: refused by default, let in only by a route that names
 * them. The database keeps the same list in `rls.is_org_member()`.
 */
export const onTheTeam = sql`string_to_array(replace(${member.role}, ' ', ''), ',') && array[${sql.join(TEAM_ROLES.map(r => sql`${r}`), sql`, `)}]::text[]`

/** What someone who isn't on the team may still ask Better-Auth: their own invitations, which organisations they are in, and to leave */
const ANYONE = new Set(['/organization/list', '/organization/get-invitation', '/organization/accept-invitation', '/organization/reject-invitation', '/organization/list-user-invitations', '/organization/leave', '/organization/create', '/organization/check-slug'])

interface OrgCall { path?: string, body?: unknown, query?: unknown }

/** The organisation a Better-Auth call is about: the one it names, else the one that is active */
export function orgsNamed(call: OrgCall, active: string | null | undefined): { ids: string[], slugs: string[] } {
  const body = (call.body ?? {}) as Record<string, unknown>
  const query = (call.query ?? {}) as Record<string, unknown>
  const text = (v: unknown) => typeof v === 'string' && v ? [v] : []
  const data = (body.data ?? {}) as Record<string, unknown>
  const ids = [...text(body.organizationId), ...text(query.organizationId), ...text(data.organizationId)]
  const slugs = [...text(body.organizationSlug), ...text(query.organizationSlug)]
  return ids.length || slugs.length ? { ids, slugs } : { ids: text(active), slugs: [] }
}

/**
 * Better-Auth's own organisation routes answer any member with the whole
 * team, emails included. True when this one must be refused: the person is in
 * the organisation it is about, and not as one of its people.
 */
export async function refusedByTeamGate(call: OrgCall, userId: string, active: string | null | undefined): Promise<boolean> {
  if (!call.path?.startsWith('/organization/') || ANYONE.has(call.path)) return false
  const { ids, slugs } = orgsNamed(call, active)
  if (!ids.length && !slugs.length) return false
  const rows = await getAdminDB().select({ role: member.role }).from(member).innerJoin(organization, eq(organization.id, member.organizationId))
    .where(and(eq(member.userId, userId), or(...ids.map(id => sql`${organization.id}::text = ${id}`), ...slugs.map(s => eq(organization.slug, s)))))
  return rows.some(r => !isTeamRole(r.role))
}
