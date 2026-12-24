import { describe, expect, it } from 'vitest'
import { channelStandIn, isPublicAddress } from '../../../layers/booking/server/utils/channelFetch'

describe('where a pasted calendar link may lead (#65, D283)', () => {
  it('only to public addresses', () => {
    for (const ip of ['8.8.8.8', '104.16.1.1', '2606:4700::1111']) expect(isPublicAddress(ip), ip).toBe(true)
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'localhost', '']) expect(isPublicAddress(ip), ip).toBe(false)
  })
  it('has a stand-in only on localhost and never in production', () => {
    expect(channelStandIn({ NUXT_CHANNEL_TEST_BASE: 'http://localhost:4013/' })).toBe('http://localhost:4013')
    expect(channelStandIn({ NUXT_CHANNEL_TEST_BASE: 'http://localhost:4013', NUXT_SITE_ENV: 'production' })).toBeNull()
    expect(channelStandIn({ NUXT_CHANNEL_TEST_BASE: 'https://example.com' })).toBeNull()
    expect(channelStandIn({})).toBeNull()
  })
})
