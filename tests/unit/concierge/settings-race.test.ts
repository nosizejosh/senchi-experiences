import { getTableName, type Table } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// #1135: the concierge's cap and switch read while they are saved must not be kept
const db = vi.hoisted(() => ({ row: undefined as { value: unknown, updatedAt: Date } | undefined, held: null as null | Promise<void>, reads: 0, spent: undefined as object | undefined }))

vi.mock('../../../layers/activity/server/utils/trace', () => ({ trace: async () => {} }))
// What a guest's message needs and the settings don't: prices, tools, emails and the job queue, which starts as its file loads
vi.mock('../../../server/plugins/pgboss', () => ({ usePgBoss: () => ({}) }))
vi.mock('../../../layers/booking/server/utils/attention', () => ({ attentionRecipients: () => [] }))
vi.mock('../../../layers/booking/server/utils/retentionPeriods', () => ({ retentionEras: async () => [] }))
vi.mock('../../../layers/catalogue/server/utils/planQuote', () => ({ planDay: async () => null }))
vi.mock('../../../layers/concierge/server/utils/conciergeTools', () => ({ runConciergeTool: async () => null }))
vi.mock('../../../layers/field/server/utils/atlasAsks', () => ({ forgetAsks: async () => {}, noteAsks: async () => {} }))
vi.mock('../../../server/utils/db-admin', () => {
  // As Postgres: what a read gives is the row as it was when the read began, however late the answer comes
  const select = () => ({ from: (table: Table) => ({ where: () => ({ limit: async () => {
    if (getTableName(table) !== 'platform_setting') return db.spent ? [db.spent] : []
    db.reads++
    const seen = db.row
    if (db.held) await db.held
    return seen ? [seen] : []
  } }) }) })
  const tx = {
    select, execute: async () => ({ rows: [] }),
    insert: () => ({ values: async (v: { value?: unknown, updatedAt?: Date }) => { if (v.value) db.row = { value: v.value, updatedAt: v.updatedAt! } } }),
    update: () => ({ set: (v: { value: unknown, updatedAt: Date }) => ({ where: async () => { db.row = v } }) })
  }
  // Nobody can claim the month's email again
  const update = () => ({ set: () => ({ where: () => ({ returning: async () => [] }) }) })
  return { getAdminDB: () => ({ select, update, transaction: (f: (t: typeof tx) => unknown) => f(tx) }) }
})

const AT = new Date('2027-01-02T09:00:00Z')

describe('the concierge\'s settings, read while they are saved', () => {
  beforeEach(() => {
    db.row = undefined
    db.held = null
    db.reads = 0
    db.spent = undefined
    vi.resetModules()
    vi.useFakeTimers({ now: AT, toFake: ['Date'] })
    vi.stubEnv('NUXT_CONCIERGE_ENABLED', 'true')
    vi.stubEnv('NUXT_CONCIERGE_API_KEY', 'test')
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  /** Starts `read`, saves a cap of 0 while it waits for the database, then lets it finish */
  async function savedMeanwhile<T>(read: () => Promise<T>): Promise<T> {
    const { saveConciergeSettings } = await import('../../../layers/concierge/server/utils/conciergeService')
    const { CONCIERGE_DEFAULTS } = await import('../../../layers/concierge/shared/utils/concierge')
    let answer = () => {}
    db.held = new Promise<void>(r => answer = r)
    const early = read()
    db.held = null
    await saveConciergeSettings({ ...CONCIERGE_DEFAULTS, capCedis: 0 }, { userId: 'u', reason: 'stop it now', basedOn: null })
    answer()
    return early
  }

  it('the old cap goes to whoever asked, and the next read has the new one', async () => {
    const { getConciergeSettings } = await import('../../../layers/concierge/server/utils/conciergeSettings')
    expect((await savedMeanwhile(getConciergeSettings)).settings.capCedis).toBe(500)
    expect((await getConciergeSettings()).settings.capCedis).toBe(0)
  })

  it('a concierge switched off by its cap is off for the next guest', async () => {
    const { conciergeOn } = await import('../../../layers/concierge/server/utils/conciergeService')
    expect(await savedMeanwhile(conciergeOn)).toEqual({ on: true, why: null })
    expect(await conciergeOn()).toEqual({ on: false, why: 'cap' })
  })

  it('at the cap it is off for the next guest, the second time in a month too, when its email has gone already', async () => {
    const { alertIfNeeded, conciergeOn } = await import('../../../layers/concierge/server/utils/conciergeService')
    const { CONCIERGE_DEFAULTS } = await import('../../../layers/concierge/shared/utils/concierge')
    expect(await conciergeOn()).toEqual({ on: true, why: null })
    db.spent = { month: '2027-01-01', costMicroUsd: 1e12, alertedCapAt: AT }
    await alertIfNeeded(db.spent as never, CONCIERGE_DEFAULTS)
    expect(await conciergeOn()).toEqual({ on: false, why: 'cap' })
  })

  it('a read that always asks the database, as System → Concierge does, leaves no old copy either', async () => {
    const { getConciergeSettings } = await import('../../../layers/concierge/server/utils/conciergeSettings')
    await savedMeanwhile(() => getConciergeSettings({ fresh: true }))
    expect((await getConciergeSettings()).settings.capCedis).toBe(0)
  })

  it('with nothing saved meanwhile, one read still serves 15 seconds of guests', async () => {
    const { getConciergeSettings } = await import('../../../layers/concierge/server/utils/conciergeSettings')
    await getConciergeSettings()
    vi.setSystemTime(AT.getTime() + 14_999)
    await getConciergeSettings()
    expect(db.reads).toBe(1)
    vi.setSystemTime(AT.getTime() + 15_000)
    await getConciergeSettings()
    expect(db.reads).toBe(2)
  })
})
