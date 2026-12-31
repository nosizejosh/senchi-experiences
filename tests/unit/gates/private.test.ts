import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { maskPath } from '../../../server/utils/keyedPaths'

// #1307, D484: a guest's own gate is a home. What opens it, and what never does
vi.mock('../../../server/utils/db-admin', () => ({ getAdminDB: () => ({}) }))
vi.mock('../../../server/plugins/pgboss', () => ({ usePgBoss: () => ({}) }))
vi.mock('../../../server/utils/ruleSettings', () => ({ rulesNow: async (g: { defaults: unknown }) => g.defaults }))
vi.mock('../../../layers/files/server/utils/guestPhoto', () => ({}))
vi.stubGlobal('createError', (e: object) => Object.assign(new Error('refused'), e))
beforeEach(() => vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: 'unit-test-secret-0123456789' })))

const ID = '01a22a6c-1111-7222-8333-444455556666'
const DAY = 86_400_000

describe('a guest\'s own gate', () => {
  it('its link names no booking and can\'t be made up', async () => {
    const { guestGateToken, readGuestToken } = await import('../../../layers/gates/server/utils/guestGate')
    const t = guestGateToken(ID, '2027-02-13')
    expect(readGuestToken(t)!.id).toBe(ID)
    expect([readGuestToken(t)!.fits('2027-02-13'), readGuestToken(t)!.fits('2027-03-06')]).toEqual([true, false])
    expect(t).toMatch(/^[\w-]{22}\.[\w-]{22}$/)
    expect(t).not.toContain('01a22a6c')
    const other = `${t.slice(0, -1)}${t.endsWith('A') ? 'B' : 'A'}`
    expect(readGuestToken(other)!.fits('2027-02-13')).toBe(false)
    for (const bad of [t.slice(0, 22), `${t}x`, '', ID]) expect(readGuestToken(bad), bad).toBeNull()
    vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: 'another-secret-9876543210' }))
    expect(guestGateToken(ID, '2027-02-13')).not.toBe(t)
  })
  it('opens two hours before its day, and closes some hours past the end of it', async () => {
    const { guestGateEnds, guestGateOpens } = await import('../../../layers/gates/server/utils/guestGate')
    expect(guestGateEnds('2027-02-13', 6).toISOString()).toBe('2027-02-14T06:00:00.000Z')
    expect([guestGateOpens('2027-02-13', new Date('2027-02-12T21:59:00Z')), guestGateOpens('2027-02-13', new Date('2027-02-12T22:00:00Z'))]).toEqual([false, true])
  })
  it('with no secret set, nothing is given', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: '' }))
    vi.stubEnv('NUXT_BETTER_AUTH_SECRET', '')
    const { guestGateToken } = await import('../../../layers/gates/server/utils/guestGate')
    expect(() => guestGateToken(ID, '2027-02-13')).toThrow()
    vi.unstubAllEnvs()
  })
})

describe('a photo that isn\'t public', () => {
  it('opens at a sealed address for that photo alone, for a few days', async () => {
    const { gatePhotoAddress, gatePhotoSealed } = await import('../../../layers/gates/server/utils/gatePhoto')
    const now = Date.parse('2027-02-13T09:00:00Z')
    expect(gatePhotoAddress(ID, 750, true, now)).toBe(`/api/gates/photo/${ID}/750.webp`)
    const s = new URL(gatePhotoAddress(ID, 750, false, now), 'https://x.test').searchParams.get('s')
    expect(gatePhotoSealed(ID, s, now)).toBe(true)
    expect(gatePhotoSealed(ID, s, now + 4 * DAY)).toBe(false)
    expect(gatePhotoSealed(ID.replace('6666', '6667'), s, now)).toBe(false)
    // Its end can't be moved on without the seal
    const later = `${(Math.floor(now / 1000) + 90 * 86_400).toString(36)}.${s!.split('.')[1]}`
    expect([gatePhotoSealed(ID, later, now), gatePhotoSealed(ID, undefined, now), gatePhotoSealed(ID, 'x', now)]).toEqual([false, false, false])
  })
})

describe('where a guest\'s gate may be read', () => {
  const read = (f: string) => readFileSync(join(__dirname, '../../..', f), 'utf8')
  it('the driver list says there is one and nothing about it; the access log holds no key', () => {
    expect(read('layers/tripdays/server/utils/tripDrivers.ts')).not.toMatch(/guestGateToken|giveGuestGate/)
    for (const p of ['/pin/', '/gate/', '/api/gates/pin/', '/api/gates/private/']) expect(maskPath(`${p}k3y.sig`), p).toBe(`${p}…`)
    expect(read('server/middleware/0.common.ts')).toContain('maskPath(String(url))')
  })
  it('the public answer never reads a guest\'s own', () => {
    for (const f of ['layers/gates/server/api/gates/at/[business]/index.get.ts', 'layers/gates/server/api/gates/at/[business]/[product].get.ts']) expect(read(f)).not.toMatch(/guestGate/)
  })
})
