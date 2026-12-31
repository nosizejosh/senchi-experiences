import { and, eq, inArray, sql } from 'drizzle-orm'
import { channelFeed, channelNight, channelServed, product, scheduleException, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { addDaysIso } from '../../../catalogue/shared/utils/quote'
import { slotsFor } from '../../../catalogue/shared/utils/slots'
import { ghanaToday } from '../../shared/utils/cancel'
import { CHANNEL_RULES, ECHO_MINUTES, HORIZON_DAYS, nightsOf } from '../../shared/utils/channels'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { buildCalendar, CalendarError, parseCalendar } from '../../shared/utils/ical'
import { takenOn } from '../../shared/utils/staySpace'
import { fetchCalendar } from './channelFetch'
import { readStaySpace } from './staySpace'

type Feed = typeof channelFeed.$inferSelect

/** One read of a feed at a time in this process: a second asker gets the first one's answer */
const reading = new Map<string, Promise<boolean>>()

/**
 * Reads one channel's calendar and keeps its nights (#65, D316). True when it
 * was read. A calendar that can't be read, or isn't whole, changes nothing:
 * the nights from the last good read still stand.
 */
export function readFeed(feed: Pick<Feed, 'id' | 'organizationId' | 'channel' | 'importUrl'>, timeoutMs?: number): Promise<boolean> {
  const running = reading.get(feed.id)
  if (running) return running
  const run = read(feed, timeoutMs).finally(() => reading.delete(feed.id))
  reading.set(feed.id, run)
  return run
}

async function read(feed: Pick<Feed, 'id' | 'organizationId' | 'channel' | 'importUrl'>, timeoutMs?: number): Promise<boolean> {
  const db = getAdminDB()
  // When we asked, not when it answered: a night is never taken for our echo because the answer was slow
  const asked = new Date()
  let nights: ReturnType<typeof nightsOf>
  try {
    nights = nightsOf(feed.channel, parseCalendar(await fetchCalendar(feed.channel, feed.importUrl, timeoutMs)), ghanaToday(asked))
  }
  catch (err) {
    const why = err instanceof CalendarError ? err.message : 'The calendar couldn\'t be read.'
    if (!(err instanceof CalendarError)) console.error(`[channels] ${feed.id} not read: ${String((err as Error)?.name)}`)
    await db.update(channelFeed).set({ lastTriedAt: asked, lastError: why }).where(and(eq(channelFeed.id, feed.id), eq(channelFeed.importUrl, feed.importUrl)))
    return false
  }
  return db.transaction(async (tx) => {
    const [now] = (await tx.execute(sql`select import_url, last_read_at from channel_feed where id = ${feed.id}::uuid for update`)).rows as Array<{ import_url: string, last_read_at: string | Date | null }>
    // Removed, or given another link, while this was being read
    if (!now || now.import_url !== feed.importUrl) return false
    // Another server read it after we asked: its answer is newer
    if (now.last_read_at && new Date(now.last_read_at) > asked) return true
    const today = ghanaToday(asked)
    const kept = JSON.stringify([...nights.keys()])
    await tx.execute(sql`delete from channel_night where feed_id = ${feed.id}::uuid and on_date >= ${today}::date and on_date::text not in (select jsonb_array_elements_text(${kept}::jsonb))`)
    if (nights.size) {
      await tx.insert(channelNight).values([...nights].map(([onDate, n]) => ({ feedId: feed.id, organizationId: feed.organizationId, onDate, ...n, firstSeenAt: asked })))
        .onConflictDoUpdate({ target: [channelNight.feedId, channelNight.onDate], set: {
          kind: sql`excluded.kind`,
          eventOn: sql`excluded.event_on`,
          // A booking there that became a closed date was cancelled: what closes it now may be our own calendar
          firstSeenAt: sql`case when channel_night.kind = 'booking' and excluded.kind <> 'booking' then excluded.first_seen_at else channel_night.first_seen_at end`
        } })
    }
    await tx.update(channelFeed).set({ lastTriedAt: asked, lastReadAt: asked, lastError: null, alertedAt: null }).where(eq(channelFeed.id, feed.id))
    return true
  })
}

/** Every five minutes: reads the calendars whose host's `readMinutes` have passed. A few at a time, one failure never stopping the rest */
export async function readDueFeeds(now = new Date()): Promise<{ read: number, failed: number }> {
  const feeds = await getAdminDB().select().from(channelFeed)
  const due: Feed[] = []
  for (const f of feeds) {
    const { readMinutes } = await rulesNow(CHANNEL_RULES, f.organizationId)
    // Half a minute of slack, so a five-minute job doesn't make fifteen minutes twenty
    if (!f.lastTriedAt || now.getTime() - f.lastTriedAt.getTime() >= readMinutes * 60_000 - 30_000) due.push(f)
  }
  let read = 0
  for (let i = 0; i < due.length; i += 5) {
    const done = await Promise.all(due.slice(i, i + 5).map(f => readFeed(f).catch(() => false)))
    read += done.filter(Boolean).length
  }
  return { read, failed: due.length - read }
}

/**
 * Before a guest books: the calendars of the stays asked for, and of the
 * rooms that share their space, read again when older than the host's
 * `bookMinutes`. Waits 4 seconds at most; a channel that is down doesn't stop
 * a sale here (the host is told after `alertHours`).
 */
export async function freshenFeeds(which: { slugs?: string[], productIds?: string[] }): Promise<void> {
  const asked = which.slugs?.length ? inArray(product.slug, which.slugs) : which.productIds?.length ? inArray(product.id, which.productIds) : null
  if (!asked) return
  const db = getAdminDB()
  const stays = await db.select({ id: product.id, whole: product.partOfProductId }).from(product).where(and(asked, eq(product.priceBasis, 'night')))
  if (!stays.length) return
  const roots = [...new Set(stays.map(s => s.whole ?? s.id))]
  const feeds = await db.select({ feed: channelFeed }).from(channelFeed).innerJoin(product, eq(product.id, channelFeed.productId))
    .where(sql`coalesce(${product.partOfProductId}, ${product.id}) in (${sql.join(roots.map(i => sql`${i}::uuid`), sql`, `)})`)
  const now = Date.now()
  const stale: Feed[] = []
  for (const { feed: f } of feeds) {
    const { bookMinutes } = await rulesNow(CHANNEL_RULES, f.organizationId)
    const old = !f.lastReadAt || now - f.lastReadAt.getTime() > bookMinutes * 60_000
    // One that just failed isn't asked again for a minute, or every booking would wait on it
    if (old && !(f.lastError && f.lastTriedAt && now - f.lastTriedAt.getTime() < 60_000)) stale.push(f)
  }
  await Promise.all(stale.map(f => readFeed(f, 4000).catch(() => false)))
}

/**
 * The nights a channel is told are taken (#65, D316): sold here, on another
 * channel, or to a room sharing the space; not on sale by the stay's
 * schedule; and the nearest `noticeDays` nights, because channels read this
 * only every few hours. Never that channel's own nights, or a cancellation
 * there would never free them, and not guests still paying.
 */
export async function nightsForChannel(feed: Pick<Feed, 'id' | 'organizationId' | 'productId'>, now = new Date()): Promise<string[]> {
  const db = getAdminDB()
  const today = ghanaToday(now)
  const [rules, exceptions, space, { noticeDays }] = await Promise.all([
    db.select().from(scheduleRule).where(eq(scheduleRule.productId, feed.productId)),
    db.select().from(scheduleException).where(eq(scheduleException.productId, feed.productId)),
    readStaySpace(db, [feed.productId], today, addDaysIso(today, HORIZON_DAYS), { feedId: feed.id, soldOnly: true }),
    rulesNow(CHANNEL_RULES, feed.organizationId)
  ])
  const rooms = new Map<string, number>()
  for (const s of slotsFor(rules, exceptions, today, HORIZON_DAYS + 1)) if (!s.closed) rooms.set(s.onDate, Math.max(rooms.get(s.onDate) ?? 0, s.capacity))
  const out: string[] = []
  for (let i = 0; i <= HORIZON_DAYS; i++) {
    const d = addDaysIso(today, i)
    if (i < noticeDays || (rooms.get(d) ?? 0) - takenOn(space, feed.productId, d) < 1) out.push(d)
  }
  return out
}

/**
 * Our calendar for one channel, as it fetches it. Its own is read first
 * (unless that was done seconds ago), so a booking made there while
 * our calendar still showed the night free is known as theirs before we tell
 * them the night is taken; without that, it would look like our own echo.
 * If theirs can't be read, new nights are still told but not noted: a true
 * double booking shows as one, at the cost of a false alarm.
 *
 * `look`: a person opening the link in a browser. They get the same calendar,
 * and nothing is noted, because the channel still hasn't heard.
 */
export async function calendarFor(feed: Feed, host: string, look = false): Promise<string> {
  if (look) return buildCalendar(await nightsForChannel(feed), { uid: feed.id, host, now: new Date(), brand: siteBrand() })
  const db = getAdminDB()
  const known = feed.lastReadAt && Date.now() - feed.lastReadAt.getTime() < 10_000 && !feed.lastError ? true : await readFeed(feed, 5000).catch(() => false)
  const now = new Date()
  const nights = await nightsForChannel(feed, now)
  await db.transaction(async (tx) => {
    await tx.execute(sql`select id from channel_feed where id = ${feed.id}::uuid for update`)
    const list = JSON.stringify(nights)
    await tx.execute(sql`delete from channel_served where feed_id = ${feed.id}::uuid and on_date < ${ghanaToday(now)}::date`)
    await tx.execute(sql`update channel_served set dropped_at = ${now.toISOString()}::timestamptz where feed_id = ${feed.id}::uuid and dropped_at is null and on_date::text not in (select jsonb_array_elements_text(${list}::jsonb))`)
    if (known && nights.length) {
      // Told again after a gap: the first telling still counts only if the channel has been echoing it since
      await tx.insert(channelServed).values(nights.map(onDate => ({ feedId: feed.id, organizationId: feed.organizationId, onDate, firstServedAt: now })))
        .onConflictDoUpdate({
          target: [channelServed.feedId, channelServed.onDate],
          set: {
            firstServedAt: sql`case when channel_served.dropped_at is null or exists (select 1 from channel_night n where n.feed_id = channel_served.feed_id and n.on_date = channel_served.on_date and n.first_seen_at >= channel_served.first_served_at and n.first_seen_at < channel_served.dropped_at and (select f.last_read_at from channel_feed f where f.id = channel_served.feed_id) < channel_served.dropped_at + make_interval(mins => ${ECHO_MINUTES})) then channel_served.first_served_at else excluded.first_served_at end`,
            droppedAt: null
          }
        })
    }
    await tx.update(channelFeed).set({ exportedAt: now, exportAlertedAt: null }).where(eq(channelFeed.id, feed.id))
  })
  return buildCalendar(nights, { uid: feed.id, host, now, brand: siteBrand() })
}
