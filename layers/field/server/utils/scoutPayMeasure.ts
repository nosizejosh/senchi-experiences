import { sql } from 'drizzle-orm'
import { scoutPayLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { payOnThroughout } from '../../shared/utils/scoutPay'
import { scoutPayEras } from './scoutPay'
import { scoutPayLines } from './scoutPayRead'

/**
 * What R22 counts for some dates (#1107, D503), over the whole platform.
 * - `cost`: scouts' base, transport and data, and fees for verified partners,
 *   less fees taken back. Not first bookings: they are paid once something
 *   sells, not to try it (the Senchi Scouts doc counts it so).
 * - `whole`: pay was on for all of those dates. Switched on part way, the
 *   month's base was paid by hand, and the cost would come out far too low.
 * - `tried`: experiences tried in person, passed or not, once each.
 * - `packs`, `right`: businesses whose first pack was settled then, and those
 *   that passed. One sent back after it had passed was right the first time;
 *   one its scout took back says nothing.
 */
export async function triedAndSpent(d: { from: string, to: string }): Promise<{ cost: number, whole: boolean, tried: number, packs: number, right: number }> {
  const [r] = (await getAdminDB().execute(sql`
    select (select coalesce(sum(amount_pesewas), 0) from scout_pay_line where kind <> 'first_booking' and on_date between ${d.from}::date and ${d.to}::date) as cost,
      (select count(distinct prospect_id) from field_verify where tested_on between ${d.from}::date and ${d.to}::date) as tried,
      count(*) as packs, count(*) filter (where stage = 'passed' or failed_at = 'passed') as right
    from (select distinct on (prospect_id) stage, failed_at, ended_at from field_verify where stage <> 'taken_back' order by prospect_id, sent_at, id) f
    where stage in ('passed', 'returned') and (ended_at at time zone 'UTC')::date between ${d.from}::date and ${d.to}::date`)).rows as Record<'cost' | 'tried' | 'packs' | 'right', string>[]
  return { cost: Number(r!.cost), whole: payOnThroughout(await scoutPayEras(), d), tried: Number(r!.tried), packs: Number(r!.packs), right: Number(r!.right) }
}

/** What is behind them, for the control room: each line, each experience tried and each first pack, by the same rules */
export async function triedBehind(d: { from: string, to: string }) {
  const paid = (await scoutPayLines(sql`${scoutPayLine.kind} <> 'first_booking' and ${scoutPayLine.onDate} between ${d.from}::date and ${d.to}::date`))
  const tried = (await getAdminDB().execute(sql`
    select distinct on (v.prospect_id) v.id, p.name, v.tested_on::text as on from field_verify v join field_prospect p on p.id = v.prospect_id where v.tested_on between ${d.from}::date and ${d.to}::date order by v.prospect_id, v.tested_on`)).rows as { id: string, name: string, on: string }[]
  const packs = (await getAdminDB().execute(sql`
    select f.id, p.name, (f.stage = 'passed' or coalesce(f.failed_at = 'passed', false)) as right
    from (select distinct on (prospect_id) id, prospect_id, stage, failed_at, ended_at from field_verify where stage <> 'taken_back' order by prospect_id, sent_at, id) f join field_prospect p on p.id = f.prospect_id
    where f.stage in ('passed', 'returned') and (f.ended_at at time zone 'UTC')::date between ${d.from}::date and ${d.to}::date order by p.name`)).rows as { id: string, name: string, right: boolean }[]
  return { paid, tried, packs }
}
