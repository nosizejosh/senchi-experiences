// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest'
import { isNodeServer } from '../../../server/utils/runtimeConfig'

// Guards D20: an empty build-time preset must still mean "long-running Node
// server" (one shared pool), never "new pool per request".
describe('isNodeServer', () => {
  const saved = process.env.NUXT_NITRO_PRESET
  afterEach(() => {
    if (saved === undefined) delete process.env.NUXT_NITRO_PRESET
    else process.env.NUXT_NITRO_PRESET = saved
  })

  it('is true when no preset is known (Railway)', () => {
    delete process.env.NUXT_NITRO_PRESET
    expect(isNodeServer()).toBe(true)
  })

  it('is true for node-server', () => {
    process.env.NUXT_NITRO_PRESET = 'node-server'
    expect(isNodeServer()).toBe(true)
  })

  it('is false only for Cloudflare presets', () => {
    process.env.NUXT_NITRO_PRESET = 'cloudflare-module'
    expect(isNodeServer()).toBe(false)
  })
})
