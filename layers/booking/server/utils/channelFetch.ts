import http from 'node:http'
import https from 'node:https'
import { lookup } from 'node:dns'
import { BlockList, isIP } from 'node:net'
import { CalendarError } from '../../shared/utils/ical'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { channelUrlProblem, type StayChannel } from '../../shared/utils/channels'

/**
 * Reads a calendar from an address a host typed in (#65, D316). The address
 * is untrusted: https only, on the channel's own site where it has one, and
 * the connection is made only to a public address, checked at the moment it
 * connects (so a name can't point somewhere else afterwards), at every
 * redirect, inside a time and size limit. Errors say what went wrong and
 * never the link: it opens the calendar to anyone who has it.
 */
const PRIVATE = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) PRIVATE.addSubnet(net, bits, 'ipv4')
// Everything outside 2000::/3 is refused below; these are the special ranges inside it (documentation, Teredo, 6to4)
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) PRIVATE.addSubnet(net, bits, 'ipv6')

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) return !PRIVATE.check(ip, 'ipv4')
  return v === 6 && /^[23][0-9a-f]{3}:/i.test(ip) && !PRIVATE.check(ip, 'ipv6')
}

const publicLookup: NonNullable<https.RequestOptions['lookup']> = (host, options, done) => {
  lookup(host, { ...options, all: true }, (err, found) => {
    if (err) return done(err, '', 4)
    if (!found.length || found.some(a => !isPublicAddress(a.address))) return done(new CalendarError('That link doesn\'t lead to a public website.'), '', 4)
    if (options.all) return (done as unknown as (e: null, a: typeof found) => void)(null, found)
    done(null, found[0]!.address, found[0]!.family)
  })
}

const BYTES_MAX = 1024 * 1024
const REDIRECTS_MAX = 3

/** A stand-in channel on localhost, for the smoke test; never in production */
export function channelStandIn(env: Record<string, string | undefined> = process.env): string | null {
  const asked = String(env.NUXT_CHANNEL_TEST_BASE || '').trim().replace(/\/$/, '')
  return /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(asked) && env.NUXT_SITE_ENV !== 'production' ? asked : null
}

function get(url: URL, signal: AbortSignal): Promise<{ status: number, location: string | null, body: string }> {
  const standIn = url.origin === channelStandIn()
  return new Promise((resolve, reject) => {
    const req = (standIn ? http : https).get(url, { signal, headers: { 'accept': 'text/calendar, text/plain;q=0.5, */*;q=0.1', 'accept-encoding': 'identity', 'user-agent': `${siteBrand().name.replace(/[^A-Za-z0-9]/g, '') || 'Site'}/1.0 (calendar sync)` }, ...(standIn ? {} : { lookup: publicLookup }) }, (res) => {
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400) {
        res.resume()
        return resolve({ status, location: res.headers.location ?? null, body: '' })
      }
      const parts: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size > BYTES_MAX) return void req.destroy(new CalendarError('The calendar is too big to be one stay\'s.'))
        parts.push(c)
      })
      // A connection cut half way must never read as a shorter calendar
      res.on('end', () => res.complete ? resolve({ status, location: null, body: Buffer.concat(parts).toString('utf8') }) : reject(new CalendarError('The calendar arrived cut short.')))
      res.on('error', reject)
    })
    req.on('error', reject)
  })
}

export async function fetchCalendar(channel: StayChannel, link: string, timeoutMs = 10_000): Promise<string> {
  const signal = AbortSignal.timeout(timeoutMs)
  let url = new URL(link)
  for (let hop = 0; hop <= REDIRECTS_MAX; hop++) {
    const wrong = channelUrlProblem(channel, url.href, channelStandIn())
    if (wrong) throw new CalendarError(hop ? 'The link leads somewhere that isn\'t the channel\'s own calendar.' : wrong)
    let r
    try { r = await get(url, signal) }
    catch (err) {
      if (err instanceof CalendarError) throw err
      if (signal.aborted) throw new CalendarError('The channel took too long to answer.')
      throw new CalendarError('The channel couldn\'t be reached.')
    }
    if (r.status >= 300 && r.status < 400) {
      if (!r.location) throw new CalendarError('The channel sent us on to nowhere.')
      try { url = new URL(r.location, url) }
      catch { throw new CalendarError('The channel sent us on to nowhere.') }
      continue
    }
    if ([401, 403, 404, 410].includes(r.status)) throw new CalendarError('The channel says this link no longer works. Copy its calendar link again.')
    if (r.status !== 200) throw new CalendarError(`The channel answered with an error (${r.status}).`)
    return r.body
  }
  throw new CalendarError('The link sends us round in circles.')
}
