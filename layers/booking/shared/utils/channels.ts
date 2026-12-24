/**
 * Selling a stay on Airbnb, Booking.com and other channels as well as here
 * (#65, D323): each gives a calendar link we read and reads one of ours. Pure
 * and unit-tested (tests/unit/booking/channels.test.ts); the reading, the
 * link and the alerts are in server/utils/channel*.ts. No guest details are
 * ever kept from a channel: which nights, and whether a booking took them.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import type { ChannelEvent } from './ical'

export const CHANNELS = ['airbnb', 'booking', 'other'] as const
export type StayChannel = typeof CHANNELS[number]
export const CHANNEL_NAMES: Record<StayChannel, string> = { airbnb: 'Airbnb', booking: 'Booking.com', other: 'Another channel' }

/**
 * What took a night there. Airbnb says "Reserved" or "Not available";
 * Booking.com says the same words for a booking and a closed date, so its
 * nights are `unclear`.
 */
export const NIGHT_KINDS = ['booking', 'closed', 'unclear'] as const
export type NightKind = typeof NIGHT_KINDS[number]

/** Nights read and written this far ahead: past the furthest a guest can book here (`maxDaysAhead`, at most 730 days) */
export const HORIZON_DAYS = 730

/** After a channel reads that a night is free again, how long its own calendar may take to stop showing it */
export const ECHO_MINUTES = 10

export interface ChannelRules {
  [k: string]: number
  /** Each channel's calendar is read this often */
  readMinutes: number
  /** …and again before a guest books, if it was last read longer ago than this */
  bookMinutes: number
  /** The nearest nights channels are told are taken */
  noticeDays: number
  /** The host is told when a channel's calendar can't be read for this long */
  alertHours: number
  /** …and when a channel that read ours stops for this long */
  unreadHours: number
}

/** First values, estimates until a season says otherwise (D323): Airbnb reads our calendar about every 3 hours */
export const CHANNEL_DEFAULTS: ChannelRules = { readMinutes: 15, bookMinutes: 5, noticeDays: 1, alertHours: 6, unreadHours: 24 }

export const CHANNEL_RULES: RuleGroup<ChannelRules> = {
  key: 'channels',
  title: 'Airbnb, Booking.com and other channels',
  noun: 'channel calendar rules',
  intro: 'How each stay\'s calendars are kept in step with the channels it is also sold on. Changes apply from the next read.',
  applies: 'It applies from the next time each calendar is read.',
  hostOwned: true,
  fields: [
    { key: 'readMinutes', kind: 'number', label: 'Read each channel\'s calendar every', unit: 'minutes', min: 5, max: 180, step: 5 },
    { key: 'bookMinutes', kind: 'number', label: 'Read it again before a booking when older than', help: 'So a guest here can\'t take a night just sold there.', unit: 'minutes', min: 1, max: 60 },
    { key: 'noticeDays', kind: 'number', label: 'Nights kept off the channels, from tonight', help: 'Channels read our calendar only every few hours, so the nearest nights are sold here alone. 1 is tonight; 0 keeps none.', unit: 'days', min: 0, max: 7 },
    { key: 'alertHours', kind: 'number', label: 'Tell us when a calendar can\'t be read for', unit: 'hours', min: 1, max: 72 },
    { key: 'unreadHours', kind: 'number', label: 'Tell us when a channel stops reading ours for', unit: 'hours', min: 6, max: 168 }
  ],
  defaults: CHANNEL_DEFAULTS
}

/** A booking or a closed date, from the words the channel uses. The words themselves are never kept */
export function nightKind(channel: StayChannel, summary: string): NightKind {
  if (channel === 'booking') return 'unclear'
  if (/not available|unavailable|blocked|closed/i.test(summary)) return channel === 'airbnb' ? 'closed' : 'unclear'
  if (/\b(reserved|reservation|booked|booking)\b/i.test(summary)) return 'booking'
  return 'unclear'
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The nights a channel's events take, from today to the horizon, with the day each event starts; a night in two events is a booking if either is */
export function nightsOf(channel: StayChannel, events: ChannelEvent[], today: string): Map<string, { kind: NightKind, eventOn: string }> {
  const last = addDays(today, HORIZON_DAYS)
  const out = new Map<string, { kind: NightKind, eventOn: string }>()
  for (const e of events) {
    const kind = nightKind(channel, e.summary)
    for (let d = e.startsOn < today ? today : e.startsOn; d < e.endsOn && d <= last; d = addDays(d, 1)) {
      const was = out.get(d)
      if (!was || kind === 'booking' || (kind === 'unclear' && was.kind === 'closed')) out.set(d, { kind, eventOn: e.startsOn })
    }
  }
  return out
}

/** Whether the link is one the channel gives; the server also refuses any address that isn't on the public internet */
export function channelUrlProblem(channel: StayChannel, raw: string, standIn: string | null = null): string | null {
  let u: URL
  try { u = new URL(raw.trim().replace(/^webcal:/i, 'https:')) }
  catch { return 'That isn\'t a link. Copy the whole calendar link, starting with https://' }
  if (standIn && u.origin === standIn) return null
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return 'The link must start with https://'
  const host = u.hostname.toLowerCase()
  if (/^[\d.]+$/.test(host) || host.startsWith('[') || !host.includes('.')) return 'The link must name a website'
  if (channel === 'airbnb' && !/(^|\.)airbnb\.([a-z]{2,3}|com?\.[a-z]{2})$/.test(host)) return 'That isn\'t an Airbnb link. On Airbnb: the listing\'s calendar → Availability → Connect to another website, and copy the link Airbnb shows'
  if (channel === 'booking' && !/(^|\.)booking\.com$/.test(host)) return 'That isn\'t a Booking.com link. In the extranet: Rates and availability → Sync calendars, and copy the export link'
  return null
}

/**
 * Whether a night a channel shows as taken is only our own calendar coming
 * back: channels re-export the dates they closed because we told them to.
 * Counting those would sell a night twice over in our books, and keep it
 * closed after the booking here is cancelled. A night is an echo when we had
 * already told the channel it was taken before it first showed it, and we
 * still say so. Once the channel has read that it is free, its calendar gets
 * `ECHO_MINUTES` to catch up: a night still there at a read after that is
 * theirs, because they may have sold it since. A booking the channel names
 * as one is never an echo.
 */
export function isEcho(night: { kind: NightKind, firstSeenAt: Date }, served: { firstServedAt: Date, droppedAt: Date | null } | null, lastReadAt: Date | null): boolean {
  if (night.kind === 'booking' || !served || served.firstServedAt > night.firstSeenAt) return false
  if (!served.droppedAt) return true
  return night.firstSeenAt < served.droppedAt && (!lastReadAt || lastReadAt.getTime() < served.droppedAt.getTime() + ECHO_MINUTES * 60_000)
}

/** One party in a room on a night: a booking here (its code), or a channel */
export interface ClashParty { productId: string, name: string, via: 'here' | StayChannel, channelName?: string, code?: string }

/** "SNCH-7KQ2MD in F2", "Airbnb in F5a", and what Booking.com can't say */
export function clashWords(parties: ClashParty[]): string {
  const each = parties.map(p => p.via === 'here' ? `${p.code ?? 'a booking here'} in ${p.name}` : `${p.channelName ?? CHANNEL_NAMES[p.via]} in ${p.name}`)
  return each.length < 2 ? each.join('') : `${each.slice(0, -1).join(', ')} and ${each.at(-1)}`
}

export interface ClashAlert { stay: string, date: string, parties: ClashParty[] }
export interface FeedAlert { stay: string, channel: string, what: 'unread' | 'not_reading', since: string }

/** The one email a host's people get about their calendars (staff only, no guest details) */
export function channelAlertMessage(host: { name: string, slug: string }, clashes: ClashAlert[], feeds: FeedAlert[], base: string, day: (iso: string) => string): { subject: string, text: string } {
  const n = clashes.length
  const subject = n ? `${n === 1 ? 'A night has' : `${n} nights have`} been sold twice · ${host.name}` : `A channel's calendar needs you · ${host.name}`
  const out: string[] = []
  if (n) {
    out.push('More people are booked than there are rooms. Move one of them, or call them, before they arrive:', '')
    for (const c of clashes) out.push(`- ${day(c.date)}, ${c.stay}: ${clashWords(c.parties)}`)
    if (clashes.some(c => c.parties.some(p => p.via === 'booking'))) out.push('', 'Booking.com doesn\'t say whether a night is a booking or a date closed by hand: check there first.')
    out.push('')
  }
  for (const f of feeds) {
    out.push(f.what === 'unread'
      ? `- ${f.stay}: ${f.channel}'s calendar hasn't been read since ${f.since}. New bookings there don't close nights here. Copy its calendar link again.`
      : `- ${f.stay}: ${f.channel} hasn't read our calendar since ${f.since}. Nights sold here may still be open there. Check the link is still connected there.`)
  }
  if (feeds.length) out.push('')
  out.push(`Open the stays: ${base}/admin/${host.slug}/catalogue`)
  return { subject, text: out.join('\n') }
}
