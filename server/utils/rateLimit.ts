import { timingSafeEqual } from 'node:crypto'
import { BlockList, isIP } from 'node:net'

/**
 * A small in-memory rate limiter for public form routes (interest sign-up).
 * One Railway instance in Phase 0, so memory is enough (D21 keeps auth rate
 * limiting in memory too). Keys never contain contact details: callers pass
 * the client IP or a hash.
 */
const hits = new Map<string, number[]>()

/** True if `key` has made fewer than `max` calls in the last `windowMs`; records this call */
export function allowRequest(key: string, max: number, windowMs: number): boolean {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter(t => now - t < windowMs)
  if (recent.length >= max) {
    hits.set(key, recent)
    return false
  }
  recent.push(now)
  hits.set(key, recent)
  if (hits.size > 10_000) {
    for (const [k, v] of hits) if (!v.some(t => now - t < windowMs)) hits.delete(k)
  }
  return true
}

/**
 * Cloudflare's published ranges (https://www.cloudflare.com/ips/, last
 * changed 28 Sep 2023; checked 16 Dec 2026). Only a request whose connecting
 * address is one of these, and that carries our zone's secret, may name the
 * guest with CF-Connecting-IP (#359, D172).
 */
export const CLOUDFLARE_RANGES = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
  '2a06:98c0::/29', '2c0f:f248::/32'
]

const cloudflare = new BlockList()
for (const range of CLOUDFLARE_RANGES) {
  const [net, bits] = range.split('/') as [string, string]
  cloudflare.addSubnet(net, Number(bits), isIP(net) === 6 ? 'ipv6' : 'ipv4')
}

/**
 * An address in one written form, or null when it isn't one: IPv6 compressed
 * and lower case (a dotted tail becomes hex), and an IPv4 address carried in
 * IPv6 (`::ffff:…`) as plain IPv4
 */
function plainIp(value: string | null | undefined): string | null {
  const v = (value ?? '').trim()
  const kind = isIP(v)
  if (kind === 4) return v
  if (kind !== 6) return null
  const canon = new URL(`http://[${v}]`).hostname.slice(1, -1)
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canon)
  if (!mapped) return canon
  const [hi, lo] = [parseInt(mapped[1]!, 16), parseInt(mapped[2]!, 16)]
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`
}

export function isCloudflareIp(ip: string): boolean {
  const v = plainIp(ip)
  return v ? cloudflare.check(v, isIP(v) === 6 ? 'ipv6' : 'ipv4') : false
}

/**
 * One rate-limit bucket per IPv6 /64: one home or phone gets a whole /64,
 * so its addresses would otherwise each get their own bucket
 */
export function rateBucket(address: string): string {
  const ip = plainIp(address) ?? address
  if (isIP(ip) !== 6) return ip
  const [head, tail = ''] = ip.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = ip.includes('::') ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left
  return `${groups.slice(0, 4).map(g => (parseInt(g, 16) || 0).toString(16)).join(':')}::/64`
}

export interface ClientIpInput {
  /** The socket's own address: on Railway, its proxy; locally, the caller */
  socket?: string | null
  /** X-Real-IP: Railway's edge writes it on every request, replacing any the caller sent */
  realIp?: string | null
  cfConnectingIp?: string | null
  forwardedFor?: string | null
  /** The secret our Cloudflare zone adds to every request it passes on (X-Senchi-Edge) */
  edgeKey?: string | null
  /** NUXT_CF_EDGE_SECRET; without it CF-Connecting-IP is never trusted on Railway */
  edgeSecret?: string | null
  onRailway: boolean
}

/** True when the request carries our zone's secret (compared in constant time) */
function fromOurZone(key: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret || secret.length < 16 || !key) return false
  const a = Buffer.from(key)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * The client's own address (#359, D172), or null when there is none.
 *
 * - On Railway, the address that reached Railway's edge is X-Real-IP, which
 *   the edge always overwrites. The guest is CF-Connecting-IP only when that
 *   address is Cloudflare's and the request carries our zone's secret
 *   (X-Senchi-Edge, added by a Cloudflare rule): anyone's Cloudflare Worker
 *   also calls from Cloudflare's addresses and may set CF-Connecting-IP
 *   itself. Otherwise every client-sent header (CF-Connecting-IP,
 *   X-Forwarded-For) is ignored.
 * - Off Railway, only a caller on this machine (the smoke test's scripts,
 *   which rotate X-Real-IP and X-Forwarded-For on purpose) may name an
 *   address in a header.
 */
export function resolveClientIp(r: ClientIpInput): string | null {
  const socket = plainIp(r.socket)
  let ip: string | null
  if (r.onRailway) {
    const edge = plainIp(r.realIp) ?? socket
    ip = edge && isCloudflareIp(edge) && fromOurZone(r.edgeKey, r.edgeSecret) ? (plainIp(r.cfConnectingIp) ?? edge) : edge
  } else if (socket && (socket === '127.0.0.1' || socket === '::1')) {
    ip = plainIp(r.cfConnectingIp) ?? plainIp(r.realIp) ?? plainIp(r.forwardedFor?.split(',')[0]) ?? socket
  } else {
    ip = socket
  }
  return ip
}

/** On Railway, which injects these into every service (as in liveKeys.ts, D132) */
export function onRailway(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.RAILWAY_ENVIRONMENT_ID || env.RAILWAY_ENVIRONMENT_NAME)
}

/** The client's own address behind Railway and Cloudflare (#359, D172); null when unknown */
export function clientAddress(event: Parameters<typeof getRequestIP>[0]): string | null {
  return resolveClientIp({
    socket: getRequestIP(event),
    realIp: getRequestHeader(event, 'x-real-ip'),
    cfConnectingIp: getRequestHeader(event, 'cf-connecting-ip'),
    forwardedFor: getRequestHeader(event, 'x-forwarded-for'),
    edgeKey: getRequestHeader(event, 'x-senchi-edge'),
    edgeSecret: process.env.NUXT_CF_EDGE_SECRET,
    onRailway: onRailway()
  })
}

/** The key a request's rate limits are counted under: its address, an IPv6 one by /64 (#359, D172) */
export function clientIp(event: Parameters<typeof getRequestIP>[0]): string {
  const ip = clientAddress(event)
  return ip ? rateBucket(ip) : 'unknown'
}
