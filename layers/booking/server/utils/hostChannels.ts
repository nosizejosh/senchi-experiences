import { and, asc, eq, isNull, or, sql } from 'drizzle-orm'
import { channelFeed, channelServed, product, scheduleRule, stayClash } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { ghanaToday } from '../../shared/utils/cancel'
import { CHANNEL_NAMES, channelUrlProblem, type StayChannel } from '../../shared/utils/channels'
import { BookingError } from './submitBooking'
import { channelStandIn } from './channelFetch'
import { calendarPath } from './channelLink'
import { readFeed } from './channelSync'

/** One of the host's own stays, or null: nothing about another host's is ever told apart from one that isn't there */
export async function hostStay(organizationId: string, productId: string) {
  const [p] = await getAdminDB().select({ id: product.id, name: product.name, slug: product.slug, priceBasis: product.priceBasis, whole: product.partOfProductId }).from(product)
    .where(and(eq(product.id, productId), eq(product.organizationId, organizationId))).limit(1)
  return p ?? null
}

/** Why a stay can't be connected yet; null when it can */
async function notYet(stay: { id: string, priceBasis: string }): Promise<string | null> {
  if (stay.priceBasis !== 'night') return 'Only stays priced by the night have channel calendars.'
  const rules = await getAdminDB().select({ capacity: scheduleRule.capacityPerSlot }).from(scheduleRule).where(eq(scheduleRule.productId, stay.id))
  if (!rules.length) return 'Give this stay a schedule first: a night it isn\'t on sale here is closed on the channels too.'
  if (rules.some(r => r.capacity > 1)) return 'This stay sells more than one room a night. A channel\'s calendar is one room\'s, so make each room a stay of its own first.'
  return null
}

/** A stay's channels for its page: our link for each (owners and admins only), how the reads are going, and its nights sold twice. The channel's own link is never sent back, only its site */
export async function listChannels(stay: { id: string, priceBasis: string, whole: string | null }, opts: { links: boolean }) {
  const db = getAdminDB()
  const today = ghanaToday()
  const feeds = await db.select({ f: channelFeed, nights: sql<number>`(select count(*)::int from channel_night n where n.feed_id = channel_feed.id and n.on_date >= ${today}::date)` })
    .from(channelFeed).where(eq(channelFeed.productId, stay.id)).orderBy(asc(channelFeed.createdAt))
  const base = String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const clashes = await db.select({ id: stayClash.id, onDate: stayClash.onDate, parties: stayClash.parties }).from(stayClash)
    .where(and(isNull(stayClash.resolvedAt), eq(stayClash.handled, false), or(eq(stayClash.productId, stay.id), stay.whole ? eq(stayClash.productId, stay.whole) : undefined))).orderBy(asc(stayClash.onDate)).limit(100)
  return {
    notYet: await notYet(stay),
    feeds: feeds.map(({ f, nights }) => ({
      id: f.id, channel: f.channel, name: f.name, site: new URL(f.importUrl).hostname, closedCounts: f.closedCounts, nights,
      lastReadAt: f.lastReadAt?.toISOString() ?? null, lastError: f.lastError, exportedAt: f.exportedAt?.toISOString() ?? null,
      ourLink: opts.links ? `${base}${calendarPath(f.id, f.linkVersion)}` : null
    })),
    clashes
  }
}

const cleanLink = (raw: string) => raw.trim().replace(/^webcal:/i, 'https:')

export async function addChannel(organizationId: string, stay: { id: string, priceBasis: string }, input: { channel: StayChannel, name?: string | null, importUrl: string, closedCounts: boolean }) {
  const why = await notYet(stay)
  if (why) throw new BookingError(409, why)
  const link = cleanLink(input.importUrl)
  const wrong = ownLink(link) ?? channelUrlProblem(input.channel, link, channelStandIn())
  if (wrong) throw new BookingError(400, wrong)
  const name = input.channel === 'other' ? input.name?.trim() : CHANNEL_NAMES[input.channel]
  if (!name) throw new BookingError(400, 'Name the channel.')
  const db = getAdminDB()
  const mine = await db.select({ productId: channelFeed.productId, channel: channelFeed.channel, importUrl: channelFeed.importUrl }).from(channelFeed).where(eq(channelFeed.organizationId, organizationId))
  if (mine.some(f => f.importUrl === link)) throw new BookingError(409, 'That calendar link is already used, on this stay or another. Each stay needs its own listing\'s link.')
  if (input.channel !== 'other' && mine.some(f => f.productId === stay.id && f.channel === input.channel)) throw new BookingError(409, `This stay already has ${name}'s calendar. Change its link instead.`)
  const [row] = await db.insert(channelFeed).values({ organizationId, productId: stay.id, channel: input.channel, name, importUrl: link, closedCounts: input.closedCounts }).onConflictDoNothing().returning()
  if (!row) throw new BookingError(409, 'That calendar was added a moment ago. Reload the page.')
  // Read before our link is ever shown, so what they had before is known as theirs
  await readFeed(row)
  return row.id
}

/** Our own calendar pasted back as theirs would close every night we sell */
const ownLink = (link: string) => /\/api\/calendar\//.test(link) ? 'That is our calendar\'s link, which goes to the channel. Paste the link the channel gives you.' : null

export async function changeChannel(organizationId: string, stayId: string, feedId: string, input: { importUrl?: string, closedCounts?: boolean, newLink?: true, read?: true }) {
  const db = getAdminDB()
  const mine = and(eq(channelFeed.id, feedId), eq(channelFeed.productId, stayId), eq(channelFeed.organizationId, organizationId))
  const [feed] = await db.select().from(channelFeed).where(mine).limit(1)
  if (!feed) throw new BookingError(404, 'Calendar not found')
  const set: Partial<typeof channelFeed.$inferInsert> = {}
  if (input.importUrl !== undefined) {
    const link = cleanLink(input.importUrl)
    const wrong = ownLink(link) ?? channelUrlProblem(feed.channel, link, channelStandIn())
    if (wrong) throw new BookingError(400, wrong)
    const [used] = await db.select({ id: channelFeed.id }).from(channelFeed).where(and(eq(channelFeed.organizationId, organizationId), eq(channelFeed.importUrl, link), sql`${channelFeed.id} <> ${feedId}::uuid`)).limit(1)
    if (used) throw new BookingError(409, 'That calendar link is already used on another stay. Each stay needs its own listing\'s link.')
    Object.assign(set, { importUrl: link, lastReadAt: null, lastError: null, alertedAt: null })
  }
  if (input.closedCounts !== undefined) set.closedCounts = input.closedCounts
  if (input.newLink) set.linkVersion = feed.linkVersion + 1
  const after = await db.transaction(async (tx) => {
    const row = Object.keys(set).length ? (await tx.update(channelFeed).set(set).where(mine).returning())[0] : feed
    // It may be another listing: nothing it shows is our echo until it has read ours again. Its nights stay until the new link is read
    if (row && set.importUrl && set.importUrl !== feed.importUrl) await tx.delete(channelServed).where(eq(channelServed.feedId, feedId))
    return row
  })
  if (!after) throw new BookingError(404, 'Calendar not found')
  if (input.importUrl !== undefined || input.read) await readFeed(after)
  return after
}

export async function removeChannel(organizationId: string, stayId: string, feedId: string) {
  const [gone] = await getAdminDB().delete(channelFeed).where(and(eq(channelFeed.id, feedId), eq(channelFeed.productId, stayId), eq(channelFeed.organizationId, organizationId))).returning({ channel: channelFeed.channel, name: channelFeed.name })
  if (!gone) throw new BookingError(404, 'Calendar not found')
  return gone
}
