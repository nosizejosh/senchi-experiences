import { sql } from 'drizzle-orm'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { isEcho, type StayChannel, type NightKind } from '../../shared/utils/channels'

export interface ChannelNight {
  feedId: string
  productId: string
  channel: StayChannel
  name: string
  onDate: string
  kind: NightKind
  /** The day the channel's event starts: tells two of its bookings in a row apart */
  eventOn: string
  /** Dates closed by hand on this channel close them here too */
  closedCounts: boolean
  /** Only our own calendar coming back (`isEcho()`): never counted */
  echo: boolean
}

/** The nights the channels show as taken, `from` to `to` inclusive, for these stays (#65, D316) */
export async function readChannelNights(db: Pick<ReturnType<typeof getAdminDB>, 'execute'>, productIds: string[], from: string, to: string): Promise<ChannelNight[]> {
  if (!productIds.length) return []
  const rows = (await db.execute(sql`
    select f.id, f.product_id, f.channel, f.name, f.closed_counts, n.on_date::text as on_date, n.kind, n.event_on::text as event_on, f.last_read_at, n.first_seen_at, s.first_served_at, s.dropped_at
    from channel_feed f
    join channel_night n on n.feed_id = f.id and n.on_date between ${from}::date and ${to}::date
    left join channel_served s on s.feed_id = n.feed_id and s.on_date = n.on_date
    where f.product_id in (${sql.join(productIds.map(i => sql`${i}::uuid`), sql`, `)})
    order by n.on_date, f.name`)).rows as Array<{ id: string, product_id: string, channel: StayChannel, name: string, closed_counts: boolean, on_date: string, kind: NightKind, event_on: string, last_read_at: string | Date | null, first_seen_at: string | Date, first_served_at: string | Date | null, dropped_at: string | Date | null }>
  return rows.map(r => ({
    feedId: r.id, productId: r.product_id, channel: r.channel, name: r.name, onDate: r.on_date, kind: r.kind, eventOn: r.event_on, closedCounts: r.closed_counts,
    echo: isEcho({ kind: r.kind, firstSeenAt: new Date(r.first_seen_at) }, r.first_served_at ? { firstServedAt: new Date(r.first_served_at), droppedAt: r.dropped_at ? new Date(r.dropped_at) : null } : null, r.last_read_at ? new Date(r.last_read_at) : null)
  }))
}
