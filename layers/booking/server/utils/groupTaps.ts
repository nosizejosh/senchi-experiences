import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest } from '~~/server/utils/rateLimit'

/**
 * Taps on Plan it with your group (#320, D280), counted per host, day and
 * occasion, never with the booking. A booking adds at most one in 10 seconds,
 * so a double tap counts once. Never throws: a count must not stop the share.
 */
export async function countGroupTap(b: { id: string, organizationId: string, themeSlug: string }): Promise<void> {
  if (!allowRequest(`group-tap:${b.id}`, 1, 10_000)) return
  try {
    await getAdminDB().execute(sql`
      insert into group_share_tap (id, organization_id, on_date, theme_slug, count)
      values (gen_random_uuid(), ${b.organizationId}::uuid, (now() at time zone 'UTC')::date, ${b.themeSlug}, 1)
      on conflict (organization_id, on_date, theme_slug) do update set count = group_share_tap.count + 1`)
  }
  catch (e) {
    console.warn(`[group-taps] not counted: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
  }
}

/** The host's taps by month and occasion, the most tapped first; months with none are left out */
export async function groupTaps(orgId: string, range: { from: string, to: string }): Promise<Array<{ month: string, theme: string, taps: number }>> {
  const r = await getAdminDB().execute(sql`
    select to_char(on_date, 'YYYY-MM') as month, theme_slug as theme, sum(count)::int as taps
    from group_share_tap
    where organization_id = ${orgId}::uuid and on_date >= ${`${range.from}-01`}::date and on_date < (${`${range.to}-01`}::date + interval '1 month')
    group by 1, 2 order by 1, 3 desc, 2`)
  return (r.rows as Record<string, unknown>[]).map(x => ({ month: String(x.month), theme: String(x.theme), taps: Number(x.taps) }))
}
