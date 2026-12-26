/**
 * WhatsApp's sender (#43, D299): off unless every setting is there; the
 * outbox before Meta; what Meta's answers mean; the webhook's signature.
 */
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contactHash, sendWhatsApp, templateValue, verifyWhatsAppSignature, whatsappAddress, whatsappBody, whatsappOn, whatsappSettings } from '../../../server/utils/whatsapp'

const env = {
  NUXT_WHATSAPP_ENABLED: 'true', NUXT_WHATSAPP_ACCESS_TOKEN: 'secret-token', NUXT_WHATSAPP_PHONE_NUMBER_ID: '100200300', NUXT_WHATSAPP_APP_SECRET: 'app-secret',
  NUXT_WHATSAPP_VERIFY_TOKEN: 'verify-token-0123456', NUXT_MESSAGES_ALLOWLIST: '+233240000099', NUXT_PUBLIC_BRAND_NAME: 'Harbour'
}
const T = { type: 'template' as const, name: 'payment_receipt', body: ['a'] }
const answer = (status: number, json: unknown) => vi.fn(async () => new Response(JSON.stringify(json), { status }))
const log = vi.spyOn(console, 'log').mockImplementation(() => {})
beforeEach(() => { log.mockClear() })
afterEach(() => { vi.unstubAllGlobals() })

describe('WhatsApp is off unless it is all there (D299)', () => {
  it('needs the switch and every setting', () => {
    expect(whatsappOn(env)).toBe(true)
    expect(whatsappOn({})).toBe(false)
    expect(whatsappOn({ ...env, NUXT_WHATSAPP_ENABLED: '1' })).toBe(false)
    for (const k of ['NUXT_WHATSAPP_ACCESS_TOKEN', 'NUXT_WHATSAPP_PHONE_NUMBER_ID', 'NUXT_WHATSAPP_APP_SECRET', 'NUXT_WHATSAPP_VERIFY_TOKEN', 'NUXT_PUBLIC_BRAND_NAME']) {
      expect(whatsappOn({ ...env, [k]: '' }), k).toBe(false)
      expect(whatsappSettings({ ...env, [k]: '' }).missing[0]).toContain(k)
    }
  })
  it('a stand-in only on localhost, never live or in production', () => {
    const local = { ...env, NUXT_WHATSAPP_API_BASE: 'http://localhost:4014' }
    expect(whatsappSettings(local).base).toBe('http://localhost:4014/v25.0')
    for (const e of [{ ...local, NUXT_MESSAGES_LIVE: 'true' }, { ...local, NUXT_SITE_ENV: 'production' }, { ...env, NUXT_WHATSAPP_API_BASE: 'https://evil.example' }]) expect(whatsappSettings(e).base).toBe('https://graph.facebook.com/v25.0')
  })
})

describe('sending', () => {
  it('off, or not on the allowlist: Meta is never called, and the number is not in the log', async () => {
    const f = answer(200, {})
    vi.stubGlobal('fetch', f)
    expect((await sendWhatsApp('+233240000099', T, 'x', { env: {} })).status).toBe('not_configured')
    expect((await sendWhatsApp('024 123 4567', T, 'Receipt for SNCH-1', { env })).status).toBe('held')
    expect((await sendWhatsApp('GH.13491208655302741918', T, 'x', { env })).status).toBe('held')
    expect((await sendWhatsApp('not a number', T, 'x', { env })).status).toBe('no_address')
    expect(f).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join(' ')).toMatch(/\[outbox\] whatsapp held.*Receipt for SNCH-1/)
    expect(log.mock.calls.flat().join(' ')).not.toMatch(/241234567/)
  })
  it('reads Meta\'s answers: taken, refused for good, refused for now, and no clear answer', async () => {
    const send = () => sendWhatsApp('0240000099', T, 'x', { env })
    vi.stubGlobal('fetch', answer(200, { messages: [{ id: 'wamid.1' }] }))
    expect(await send()).toEqual({ status: 'sent', id: 'wamid.1' })
    vi.stubGlobal('fetch', answer(400, { error: { code: 132001, message: 'Template does not exist for +233 24 000 0099' } }))
    expect(await send()).toMatchObject({ status: 'failed', code: 132001, retry: false, error: 'Meta refused (132001): Template does not exist for [number]' })
    vi.stubGlobal('fetch', answer(429, { error: { code: 130429, message: 'Rate limit hit' } }))
    expect(await send()).toMatchObject({ status: 'failed', retry: true })
    vi.stubGlobal('fetch', answer(502, {}))
    expect((await send()).status).toBe('unclear')
    vi.stubGlobal('fetch', vi.fn(async () => { throw Object.assign(new Error('secret-token'), { name: 'TimeoutError' }) }))
    expect(await send()).toEqual({ status: 'unclear', error: 'No answer from Meta: TimeoutError' })
  })
  it('fills a template as Meta takes it: values one line each, quick replies first, then the link', () => {
    const b = whatsappBody('+233240000099', { type: 'template', name: 'partner_ask', body: ['a\nb   c', ''], replies: ['ask:yes', 'ask:no'], link: 'x/partner' }, 'row-1') as { to: string, biz_opaque_callback_data: string, template: { components: Array<Record<string, unknown>> } }
    expect(b.to).toBe('233240000099')
    expect(b.biz_opaque_callback_data).toBe('row-1')
    expect(b.template.components[0]).toEqual({ type: 'body', parameters: [{ type: 'text', text: 'a b c' }, { type: 'text', text: '-' }] })
    expect(b.template.components.slice(1).map(c => [c.sub_type, c.index])).toEqual([['quick_reply', '0'], ['quick_reply', '1'], ['url', '2']])
    expect(templateValue('x'.repeat(500))).toHaveLength(400)
  })
  it('writes to a hidden number by Meta\'s id for it', () => {
    expect(whatsappAddress('GH.13491208655302741918')).toBe('GH.13491208655302741918')
    expect(whatsappBody('GH.13491208655302741918', { type: 'text', text: 'hi' })).toMatchObject({ recipient: 'GH.13491208655302741918' })
    expect(whatsappBody('GH.13491208655302741918', { type: 'text', text: 'hi' })).not.toHaveProperty('to')
  })
})

describe('what comes in', () => {
  it('only Meta\'s signature over the raw body is taken', () => {
    const body = Buffer.from('{"a":1}')
    const sig = `sha256=${createHmac('sha256', 'app-secret').update(body).digest('hex')}`
    expect(verifyWhatsAppSignature(body, sig, 'app-secret')).toBe(true)
    expect(verifyWhatsAppSignature(Buffer.from('{"a":2}'), sig, 'app-secret')).toBe(false)
    for (const bad of [undefined, '', 'sha256=00', sig.replace('sha256', 'sha1')]) expect(verifyWhatsAppSignature(body, bad, 'app-secret')).toBe(false)
    expect(verifyWhatsAppSignature(body, `sha256=${createHmac('sha256', '').update(body).digest('hex')}`, '')).toBe(false)
  })
  it('one number is one hash however it is written, and the hash needs the key', () => {
    expect(contactHash('024 000 0099', 'k')).toBe(contactHash('+233240000099', 'k'))
    expect(contactHash('+233240000099', 'k')).not.toBe(contactHash('+233240000099', 'other'))
  })
})
