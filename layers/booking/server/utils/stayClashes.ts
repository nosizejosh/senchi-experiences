import { createHash } from 'node:crypto'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { channelFeed, organization, product, stayClash } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { addDaysIso } from '../../../catalogue/shared/utils/quote'
import { reminderRecipients } from '../../../catalogue/server/utils/checkReminders'
import { ghanaToday } from '../../shared/utils/cancel'
import { CHANNEL_RULES, channelAlertMessage, HORIZON_DAYS, type ClashParty, type FeedAlert } from '../../shared/utils/channels'
import { findClashes, type StayRow } from '../../shared/utils/stayClash'
import { shortDay } from '../../shared/utils/partnerPortal'
import { readChannelNights } from './channelNights'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'

/** Every night from today with more parties than rooms, whatever the cause: a channel, a paid quote, staff (#65, D314, D316) */
async function clashesNow(now: Date) {
  const db = getAdminDB()
  const today = ghanaToday(now)
  const stays = (await db.execute(sql`select id, organization_id, name, part_of_product_id as whole from product where price_basis = 'night'`)).rows as Array<{ id: string, organization_id: string, name: string, whole: string | null }>
  if (!stays.length) return []
  const booked = (await db.execute(sql`
    select s.product_id, s.on_date::text as on_date, max(s.capacity) over (partition by s.product_id, s.on_date)::int as rooms, h.quantity, b.code
    from slot s join product p on p.id = s.product_id and p.price_basis = 'night'
    join hold h on h.slot_id = s.id and h.status = 'converted' join booking b on b.id = h.booking_id
    where s.on_date >= ${today}::date order by b.code`)).rows as Array<{ product_id: string, on_date: string, rooms: number, quantity: number, code: string }>
  const nights = await readChannelNights(db, stays.map(s => s.id), today, addDaysIso(today, HORIZON_DAYS))
  const rows: StayRow[] = [
    ...booked.map(r => ({ productId: r.product_id, date: r.on_date, capacity: r.rooms, rooms: r.quantity, via: 'here' as const, code: r.code })),
    // Airbnb says which nights are only closed by hand: those have nobody in them
    ...nights.filter(n => !n.echo && n.kind !== 'closed').map(n => ({ productId: n.productId, date: n.onDate, capacity: null, rooms: 1, via: n.channel, channelName: n.name }))
  ]
  return findClashes(stays.map(s => ({ id: s.id, organizationId: s.organization_id, name: s.name, whole: s.whole })), rows)
}

/** Keeps `stay_clash` in step: new ones added, ones that fit again closed, and a change of who starts one again */
export async function scanClashes(now = new Date()): Promise<{ found: number, opened: number, resolved: number }> {
  return getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('stay-clash-scan'))`)
    const found = await clashesNow(now)
    const open = await tx.select().from(stayClash).where(isNull(stayClash.resolvedAt))
    const key = (c: { productId: string, onDate: string }) => `${c.productId} ${c.onDate}`
    const byKey = new Map(open.map(c => [key(c), c]))
    let opened = 0
    for (const c of found) {
      const was = byKey.get(key(c))
      byKey.delete(key(c))
      if (!was) {
        await tx.insert(stayClash).values({ organizationId: c.organizationId, productId: c.productId, onDate: c.onDate, parties: c.parties, firstSeenAt: now })
        opened++
      }
      // Compared field by field: the database gives an object's keys back in its own order
      else if (partiesKey(was.parties) !== partiesKey(c.parties)) {
        await tx.update(stayClash).set({ parties: c.parties, handled: false, handledBy: null, notifiedAt: null, notifiedVia: null, notifyError: null }).where(eq(stayClash.id, was.id))
        opened++
      }
    }
    const gone = [...byKey.values()].map(c => c.id)
    if (gone.length) await tx.update(stayClash).set({ resolvedAt: now }).where(inArray(stayClash.id, gone))
    return { found: found.length, opened, resolved: gone.length }
  })
}
const partiesKey = (list: ClashParty[]) => list.map(p => [p.productId, p.via, p.channelName ?? '', p.code ?? ''].join('|')).sort().join(' ')

/** "14:30 on Sat 18 Jan", Ghana time (GMT all year) */
const timeOf = (d: Date) => `${d.toISOString().slice(11, 16)} on ${shortDay(d.toISOString().slice(0, 10))}`

const RETRY_MS = 15 * 60_000
const retryAfter = new Map<string, number>()

/** Tells each host, in one email, about new clashes and calendars that stopped (staff only, through the outbox) */
export async function tellHosts(now = new Date()): Promise<{ told: number, notSent: number }> {
  const db = getAdminDB()
  const clashes = await db.select({ c: stayClash, stay: product.name }).from(stayClash).innerJoin(product, eq(product.id, stayClash.productId))
    .where(and(isNull(stayClash.resolvedAt), isNull(stayClash.notifiedAt), eq(stayClash.handled, false))).orderBy(stayClash.onDate).limit(500)
  const feeds = await db.select({ f: channelFeed, stay: product.name }).from(channelFeed).innerJoin(product, eq(product.id, channelFeed.productId))
  const late: Array<FeedAlert & { id: string, org: string }> = []
  for (const { f, stay } of feeds) {
    const rules = await rulesNow(CHANNEL_RULES, f.organizationId)
    const older = (d: Date, hours: number) => now.getTime() - d.getTime() > hours * 3_600_000
    const read = f.lastReadAt ?? f.createdAt
    if (f.lastError && !f.alertedAt && older(read, rules.alertHours)) late.push({ id: f.id, org: f.organizationId, stay, channel: f.name, what: 'unread', since: timeOf(read) })
    if (f.exportedAt && !f.exportAlertedAt && older(f.exportedAt, rules.unreadHours)) late.push({ id: f.id, org: f.organizationId, stay, channel: f.name, what: 'not_reading', since: timeOf(f.exportedAt) })
  }
  const ids = [...new Set([...clashes.map(c => c.c.organizationId), ...late.map(l => l.org)])]
  if (!ids.length) return { told: 0, notSent: 0 }
  const hosts = await db.select({ id: organization.id, name: organization.name, slug: organization.slug }).from(organization).where(inArray(organization.id, ids))
  let told = 0
  let notSent = 0
  for (const h of hosts) {
    if ((retryAfter.get(h.id) ?? 0) > now.getTime()) continue
    const mine = clashes.filter(c => c.c.organizationId === h.id)
    const stopped = late.filter(l => l.org === h.id)
    const mark = async (via: 'email' | 'none', error: string | null) => {
      if (mine.length) await db.update(stayClash).set({ notifiedVia: via, notifiedAt: now, notifyError: error }).where(inArray(stayClash.id, mine.map(c => c.c.id)))
      const unread = stopped.filter(s => s.what === 'unread').map(s => s.id)
      const silent = stopped.filter(s => s.what === 'not_reading').map(s => s.id)
      if (unread.length) await db.update(channelFeed).set({ alertedAt: now }).where(inArray(channelFeed.id, unread))
      if (silent.length) await db.update(channelFeed).set({ exportAlertedAt: now }).where(inArray(channelFeed.id, silent))
    }
    try {
      const to = await reminderRecipients(h.id)
      const config = useRuntimeConfig()
      const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
      if (!to.length || !from) {
        await mark('none', 'No address to send from or to')
        notSent++
        continue
      }
      const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
      const msg = channelAlertMessage(h, mine.map(c => ({ stay: c.stay, date: c.c.onDate, parties: c.c.parties })), stopped, base, shortDay)
      const about = [...mine.map(c => `${c.c.id}:${partiesKey(c.c.parties)}`), ...stopped.map(s => `${s.id}:${s.what}:${s.since}`)].sort().join(',')
      const res = await resendInstance.emails.send(
        { from: `${siteBrand().name} <${from}>`, to, subject: msg.subject, text: msg.text },
        { idempotencyKey: `channels-${createHash('sha256').update(about).digest('hex').slice(0, 32)}` }
      )
      if (res.error && (res.error as { name?: string }).name !== 'missing_api_key') {
        retryAfter.set(h.id, now.getTime() + RETRY_MS)
        console.error(`[channels] email for ${h.slug} refused, trying again in 15 minutes: ${String(res.error.message).slice(0, 120)}`)
        continue
      }
      await mark(res.error ? 'none' : 'email', res.error ? String(res.error.message).slice(0, 300) : null)
      if (res.error) notSent++
      else told++
    }
    catch (err) {
      console.error(`[channels] ${h.slug} not told this run: ${String((err as Error)?.message ?? err).slice(0, 120)}`)
    }
  }
  return { told, notSent }
}
