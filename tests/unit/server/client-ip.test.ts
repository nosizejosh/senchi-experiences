import { describe, expect, it } from 'vitest'
import { CLOUDFLARE_RANGES, isCloudflareIp, onRailway, rateBucket, resolveClientIp } from '../../../server/utils/rateLimit'

/**
 * Rate limits count a request under its real address (#359, D172). On Railway
 * the edge overwrites X-Real-IP; a request that skipped Cloudflare must not
 * pick its own bucket with CF-Connecting-IP or X-Forwarded-For.
 */
const railwayProxy = '100.64.12.3'
const cfEdge = '172.70.1.2'
const zone = { edgeSecret: 'zone-secret-0123456789abcdef', edgeKey: 'zone-secret-0123456789abcdef' }

describe('client address on Railway (#359)', () => {
  it('through our Cloudflare zone (its secret header): the guest is CF-Connecting-IP', () => {
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: cfEdge, cfConnectingIp: '41.66.10.20', forwardedFor: `41.66.10.20, ${cfEdge}`, ...zone })).toBe('41.66.10.20')
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: '2606:4700:10::1', cfConnectingIp: '2C0F:2A80::5', ...zone })).toBe('2c0f:2a80::5')
  })
  it('from a Cloudflare address without our secret (anyone\'s Worker): CF-Connecting-IP is ignored', () => {
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: cfEdge, cfConnectingIp: '198.51.100.1' })).toBe(cfEdge)
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: cfEdge, cfConnectingIp: '198.51.100.1', edgeSecret: zone.edgeSecret, edgeKey: 'guessed' })).toBe(cfEdge)
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: cfEdge, cfConnectingIp: '198.51.100.1', edgeSecret: 'short', edgeKey: 'short' })).toBe(cfEdge)
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: cfEdge, cfConnectingIp: '198.51.100.1', edgeKey: zone.edgeKey })).toBe(cfEdge)
  })
  it('skipping Cloudflare: a sent CF-Connecting-IP or X-Forwarded-For is ignored', () => {
    for (let i = 1; i <= 5; i++) {
      expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: '203.0.113.8', cfConnectingIp: `198.51.100.${i}`, forwardedFor: `192.0.2.${i}`, ...zone })).toBe('203.0.113.8')
    }
  })
  it('a Cloudflare edge with no CF-Connecting-IP, or a garbled one, counts as the edge', () => {
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: cfEdge, ...zone })).toBe(cfEdge)
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: cfEdge, cfConnectingIp: 'not-an-ip', ...zone })).toBe(cfEdge)
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, realIp: '::ffff:ac46:102', cfConnectingIp: '41.66.10.20', ...zone })).toBe('41.66.10.20')
  })
  it('no X-Real-IP (a private request): the socket, never a header', () => {
    expect(resolveClientIp({ onRailway: true, socket: railwayProxy, cfConnectingIp: '198.51.100.1', forwardedFor: '192.0.2.1' })).toBe(railwayProxy)
  })
})

describe('client address off Railway', () => {
  it('a caller on this machine may name an address (the smoke scripts do)', () => {
    expect(resolveClientIp({ onRailway: false, socket: '127.0.0.1', forwardedFor: '10.81.0.9, 10.0.0.1' })).toBe('10.81.0.9')
    expect(resolveClientIp({ onRailway: false, socket: '::ffff:127.0.0.1', forwardedFor: '10.81.0.9' })).toBe('10.81.0.9')
    expect(resolveClientIp({ onRailway: false, socket: '127.0.0.1', realIp: '10.90.1.2' })).toBe('10.90.1.2')
    expect(resolveClientIp({ onRailway: false, socket: '::1' })).toBe('::1')
  })
  it('any other caller is its socket, whatever it sends', () => {
    expect(resolveClientIp({ onRailway: false, socket: '203.0.113.5', realIp: '1.1.1.1', cfConnectingIp: '2.2.2.2', forwardedFor: '3.3.3.3' })).toBe('203.0.113.5')
    expect(resolveClientIp({ onRailway: false })).toBeNull()
  })
  it('knows Railway by the variables Railway injects', () => {
    expect(onRailway({ RAILWAY_ENVIRONMENT_NAME: 'production' })).toBe(true)
    expect(onRailway({ RAILWAY_ENVIRONMENT_ID: 'x' })).toBe(true)
    expect(onRailway({})).toBe(false)
  })
})

describe('Cloudflare ranges and buckets', () => {
  it('matches Cloudflare and nothing else', () => {
    expect(CLOUDFLARE_RANGES).toHaveLength(22)
    for (const ip of ['173.245.48.1', '104.16.0.1', '172.71.255.254', '::ffff:162.158.1.1', '::ffff:a29e:101', '2a06:98c7::1']) expect(isCloudflareIp(ip)).toBe(true)
    for (const ip of ['100.64.0.1', '41.66.10.20', '8.8.8.8', '2001:db8::1', 'junk', '']) expect(isCloudflareIp(ip)).toBe(false)
  })
  it('one bucket per IPv6 /64; IPv4 as it is', () => {
    expect(rateBucket('2c0f:2a80:10:1:aaaa::1')).toBe('2c0f:2a80:10:1::/64')
    expect(rateBucket('2c0f:2a80:10:1:bbbb:cccc:dddd:eeee')).toBe('2c0f:2a80:10:1::/64')
    expect(rateBucket('2c0f::1')).toBe('2c0f:0:0:0::/64')
    expect(rateBucket('::1')).toBe('0:0:0:0::/64')
    expect(rateBucket('2001:db8:1::6:1.2.3.4')).toBe('2001:db8:1:0::/64')
    expect(rateBucket('::ffff:a29e:101')).toBe('162.158.1.1')
    expect(rateBucket('41.66.10.20')).toBe('41.66.10.20')
  })
})
