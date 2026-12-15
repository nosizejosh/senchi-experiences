/**
 * Web push (#246, D149): settings, only known push services are ever called,
 * the outbox (D88), and what a refusal or a gone phone looks like.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: { endpoint: string, payload: string, options: Record<string, unknown> }[] = []
let answer: () => Promise<unknown> = async () => ({ statusCode: 201 })
vi.mock('web-push', () => {
  class WebPushError extends Error {
    constructor (message: string, public statusCode: number) { super(message) }
  }
  return {
    WebPushError,
    sendNotification: async (sub: { endpoint: string }, payload: string, options: Record<string, unknown>) => {
      calls.push({ endpoint: sub.endpoint, payload, options })
      return answer()
    }
  }
})

const { pushAllowed, pushEndpointAllowed, pushHeldLine, pushSettings, sameSite, sendPush } = await import('../../../server/utils/push')
const { WebPushError } = await import('web-push') as unknown as { WebPushError: new (m: string, s: number) => Error }

// A real key pair's shape: 65-byte public, 32-byte private, base64url
const env = {
  NUXT_MESSAGES_LIVE: 'true',
  NUXT_PUBLIC_PUSH_KEY: 'B'.repeat(87),
  NUXT_PUSH_PRIVATE_KEY: 'p'.repeat(43),
  NUXT_PUSH_SUBJECT: 'mailto:ops@site.test'
}
const guest = { email: 'guest@gmail.com', phone: null }
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', p256dh: 'k'.repeat(87), auth: 'a'.repeat(22) }
const msg = { title: 'Lake day-out is tomorrow', body: 'Your plan is on your booking, SNCH-1.', url: '/booking/SNCH-1?token=t', tag: 'trip-SNCH-1' }

beforeEach(() => {
  calls.length = 0
  answer = async () => ({ statusCode: 201 })
})

describe('push settings', () => {
  it('names what is missing or malformed', () => {
    expect(pushSettings(env).missing).toEqual([])
    expect(pushSettings({}).missing).toEqual(['NUXT_PUBLIC_PUSH_KEY', 'NUXT_PUSH_PRIVATE_KEY', 'NUXT_PUSH_SUBJECT (mailto: or https:)'])
    expect(pushSettings({ ...env, NUXT_PUSH_SUBJECT: 'ops@site.test' }).missing).toEqual(['NUXT_PUSH_SUBJECT (mailto: or https:)'])
  })
})

describe('only the browsers\' push services are ever called (no server-side request forgery)', () => {
  it('takes Google, Mozilla, Apple and Windows push addresses over https', () => {
    expect(pushEndpointAllowed('https://fcm.googleapis.com/fcm/send/abc')).toBe(true)
    expect(pushEndpointAllowed('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true)
    expect(pushEndpointAllowed('https://web.push.apple.com/QGx')).toBe(true)
    expect(pushEndpointAllowed('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true)
  })
  it('refuses anything else: our own server, look-alike hosts, http, ports, credentials, junk', () => {
    for (const e of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://localhost:3000/api/admin',
      'https://169.254.169.254/latest/meta-data',
      'https://fcm.googleapis.com.evil.test/x',
      'https://evilfcm.googleapis.com/x',
      'https://push.apple.com.evil.test/x',
      'https://fcm.googleapis.com:8443/x',
      'https://user:pw@fcm.googleapis.com/x',
      'not a url',
      `https://fcm.googleapis.com/${'x'.repeat(1000)}`
    ]) expect(pushEndpointAllowed(e)).toBe(false)
  })
  it('sendPush never calls a refused address', async () => {
    expect(await sendPush({ ...sub, endpoint: 'https://localhost/x' }, msg, guest, env)).toEqual({ status: 'gone', error: 'Not a push service address' })
    expect(calls).toEqual([])
  })
})

describe('the outbox for pushes (D88)', () => {
  it('held unless live, or the booking\'s contact is on the allowlist', () => {
    expect(pushAllowed({ email: 'guest@gmail.com', phone: '+233240000001' }, {})).toBe(false)
    expect(pushAllowed({ email: 'guest@gmail.com', phone: null }, { NUXT_MESSAGES_LIVE: 'true' })).toBe(true)
    expect(pushAllowed({ email: null, phone: '024 000 0099' }, { NUXT_MESSAGES_ALLOWLIST: '+233240000099' })).toBe(true)
    expect(pushAllowed({ email: 'tester@82brands.test', phone: null }, { NUXT_MESSAGES_ALLOWLIST: '@82brands.test' })).toBe(true)
    expect(pushAllowed({ email: null, phone: null }, { NUXT_MESSAGES_ALLOWLIST: '+233240000099' })).toBe(false)
  })
  it('a held push is logged with the label and how many phones, nothing else', () => {
    const line = pushHeldLine('Trip reminder for SNCH-1', 2)
    expect(line).toMatch(/^\[outbox\] push held, not sent .*to=2 phones subject="Trip reminder for SNCH-1"$/)
  })
})

describe('sendPush', () => {
  it('asks the outbox itself: held, and nothing called, unless live or the contact is allowlisted (D88)', async () => {
    const notLive = { ...env, NUXT_MESSAGES_LIVE: 'false' }
    expect(await sendPush(sub, msg, guest, notLive)).toEqual({ status: 'held', error: 'Held by the outbox: NUXT_MESSAGES_LIVE is off' })
    expect(calls).toEqual([])
    expect(await sendPush(sub, msg, guest, { ...notLive, NUXT_MESSAGES_ALLOWLIST: 'guest@gmail.com' })).toEqual({ status: 'sent' })
  })
  it('signs with our keys, keeps it a day at most, and sends the message as JSON', async () => {
    expect(await sendPush(sub, msg, guest, env)).toEqual({ status: 'sent' })
    expect(calls[0]!.endpoint).toBe(sub.endpoint)
    expect(JSON.parse(calls[0]!.payload)).toEqual(msg)
    expect(calls[0]!.options).toMatchObject({ TTL: 86400, urgency: 'normal', topic: 'trip-SNCH-1', vapidDetails: { subject: 'mailto:ops@site.test', publicKey: env.NUXT_PUBLIC_PUSH_KEY, privateKey: env.NUXT_PUSH_PRIVATE_KEY } })
  })
  it('404 or 410: the phone is gone', async () => {
    answer = async () => { throw new WebPushError('Received unexpected response code', 410) }
    expect((await sendPush(sub, msg, guest, env)).status).toBe('gone')
  })
  it('another refusal is failed, without the endpoint in the reason', async () => {
    answer = async () => { throw new WebPushError(`Received unexpected response code 403 from ${sub.endpoint}`, 403) }
    const r = await sendPush(sub, msg, guest, env)
    expect(r).toEqual({ status: 'failed', error: 'Push refused (403): Received unexpected response code 403 from [endpoint]' })
  })
  it('not set up: failed with the names, and nothing is called', async () => {
    expect(await sendPush(sub, msg, guest, { NUXT_MESSAGES_LIVE: 'true' })).toMatchObject({ status: 'failed', error: expect.stringContaining('Not set: NUXT_PUBLIC_PUSH_KEY') })
    expect(calls).toEqual([])
  })
})

describe('who may turn reminders on: this site only (#246)', () => {
  it('the site\'s address, or https on the host the request came to', () => {
    expect(sameSite('https://senchi.test', 'https://senchi.test', 'senchi.test')).toBe(true)
    expect(sameSite('https://www.senchi.test', 'https://senchi.test', 'www.senchi.test')).toBe(true)
    expect(sameSite('http://localhost:3000', 'http://localhost:3000', 'localhost:3000')).toBe(true)
  })
  it('refuses no Origin, another site, or plain http on a public host', () => {
    expect(sameSite(undefined, 'https://senchi.test', 'senchi.test')).toBe(false)
    expect(sameSite('https://evil.test', 'https://senchi.test', 'senchi.test')).toBe(false)
    expect(sameSite('http://www.senchi.test', 'https://senchi.test', 'www.senchi.test')).toBe(false)
    expect(sameSite('null', 'https://senchi.test', 'senchi.test')).toBe(false)
  })
})
