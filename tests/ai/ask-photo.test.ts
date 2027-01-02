/**
 * `askDesk()` holds a photo to the desk's own settings (#1264, D488): off,
 * over a limit, or let through to the model with the limits it was held to.
 * The database, the event log and the provider are stand-ins; the rest is
 * the gateway's own.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AI_DESK_RULES } from '../../layers/concierge/shared/utils/aiDeskRules'
import { photoToShow } from '../../layers/concierge/server/utils/deskCall'

const now = vi.hoisted(() => ({ rules: {} as Record<string, unknown>, traced: [] as Array<{ action: string, facts: Record<string, unknown> }>, tasks: [] as Array<Record<string, unknown>>, bodies: [] as string[] }))
vi.mock('~~/server/utils/ruleSettings', () => ({ rulesNow: async () => now.rules }))
vi.mock('~~/server/utils/drivers', () => ({ resendInstance: {} }))
vi.mock('~~/server/utils/db-admin', () => {
  const rows: unknown = new Proxy(() => rows, { get: (_, k) => k === 'then' ? (done: (r: unknown[]) => void) => done([]) : rows })
  return { getAdminDB: () => rows }
})
vi.mock('../../layers/activity/server/utils/trace', () => ({ trace: async (e: typeof now.traced[number]) => { now.traced.push(e) } }))
vi.mock('../../layers/booking/server/utils/attention', () => ({ attentionRecipients: () => [] }))
vi.mock('../../layers/concierge/server/utils/deskTasks', () => ({ leaveTask: async (t: Record<string, unknown>) => { now.tasks.push(t); return 'task-1' } }))
vi.mock('../../layers/concierge/server/utils/conciergeSettings', async () => ({ getConciergeSettings: async () => ({ settings: (await import('../../layers/concierge/shared/utils/concierge')).CONCIERGE_DEFAULTS }), monthSpend: async () => ({}) }))
vi.mock('../../layers/concierge/server/utils/conciergeEnv', () => ({ conciergeEnv: () => ({ enabled: true, keySet: true, key: 'k', provider: 'anthropic', model: 'm', baseUrl: 'http://localhost:4013' }) }))

const { askDesk } = await import('../../layers/concierge/server/utils/aiGateway')
const photo = photoToShow(Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...Array(40).fill(3)]))!
const ask = (photos: number) => askDesk({ desk: 'supply', prompt: 'supply.desk', context: { siteName: 'Site', today: '2027-01-15' }, history: [{ role: 'user', text: 'What is it?' }], outside: Array(photos).fill({ what: 'a licence', photo }), tools: [], exec: async () => '{}' })
const set = (o: Record<string, unknown>) => { now.rules = { ...AI_DESK_RULES.supply!.defaults, switch: 'on', ...o } }

beforeEach(() => {
  now.traced = []; now.tasks = []; now.bodies = []
  vi.stubGlobal('fetch', async (_: string, i: RequestInit) => { now.bodies.push(String(i.body)); return new Response(JSON.stringify({ content: [{ type: 'text', text: 'A licence.' }], usage: { input_tokens: 1568, output_tokens: 4 } })) })
})

describe('askDesk() and the photo settings', () => {
  it('off, as it starts: refused, traced and left for a person, and no model is asked', async () => {
    set({})
    expect(await ask(1)).toEqual({ refused: 'photos_off', task: 'task-1' })
    expect(now.traced.map(t => [t.action, t.facts.reason])).toEqual([['ai.refused', 'photos_off']])
    expect([now.tasks.map(t => t.why), now.bodies]).toEqual([['photos_off'], []])
  })
  it('on, the number set is the number held to', async () => {
    set({ photos: 'on', mostPhotos: 1 })
    expect(await ask(2)).toMatchObject({ refused: 'photo_limits' })
    expect(now.bodies).toEqual([])
    expect(await ask(1)).toMatchObject({ reply: 'A licence.' })
    expect(now.bodies.map(b => b.split(photo.data).length - 1)).toEqual([1])
    expect(JSON.stringify(now.traced)).not.toContain(photo.data)
  })
  it('a desk that is off says that first', async () => {
    set({ switch: 'off' })
    expect(await ask(1)).toMatchObject({ refused: 'switched_off' })
  })
})
