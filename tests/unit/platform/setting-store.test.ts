import { beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import type { RuleGroup } from '../../../layers/shared/shared/utils/ruleSettings'

// #1005: a setting read while it is saved must not be kept
const db = vi.hoisted(() => ({ row: undefined as { value: unknown, updatedAt: Date } | undefined, held: null as null | Promise<void> }))

vi.mock('../../../server/utils/auditLogger', () => ({ logAuditEvent: async () => {} }))
vi.mock('../../../server/utils/db-admin', () => {
  // As Postgres: what a read gives is the row as it was when the read began, however late the answer comes
  const select = () => ({ from: () => ({ where: () => ({ limit: async () => {
    const seen = db.row
    const wait = db.held
    if (wait) await wait
    return seen ? [seen] : []
  } }) }) })
  const tx = {
    select, execute: async () => ({ rows: [] }),
    insert: () => ({ values: async (v: { value?: unknown, updatedAt?: Date }) => { if (v.value) db.row = { value: v.value, updatedAt: v.updatedAt! } } }),
    update: () => ({ set: (v: { value: unknown, updatedAt: Date }) => ({ where: async () => { db.row = v } }) })
  }
  return { getAdminDB: () => ({ select, transaction: async (f: (t: typeof tx) => unknown) => {
    const wait = db.held
    db.held = null
    const out = await f(tx)
    db.held = wait
    return out
  } }) }
})

const G: RuleGroup<{ [k: string]: number, hours: number }> = { key: 'store_test', title: 'Test rules', intro: '', fields: [{ key: 'hours', kind: 'number', label: 'Hours', unit: 'hours', min: 1, max: 48 }], defaults: { hours: 24 } }

describe('a setting read while it is saved', () => {
  beforeEach(() => {
    db.row = undefined
    db.held = null
    vi.resetModules()
  })

  it('is given to whoever asked, and the next read has what was saved', async () => {
    const { getRules, rulesNow, saveRules } = await import('../../../server/utils/ruleSettings')
    let answer = () => {}
    db.held = new Promise<void>(r => answer = r)
    const early = getRules(G)
    db.held = null
    await saveRules(G, { hours: 6 }, { userId: 'u', reason: 'shorter', basedOn: null })
    answer()
    expect((await early).settings.hours).toBe(24)
    expect((await rulesNow(G)).hours).toBe(6)
  })

  it('is kept as before when nothing is saved meanwhile', async () => {
    const { rulesNow } = await import('../../../server/utils/ruleSettings')
    expect((await rulesNow(G)).hours).toBe(24)
    db.row = { value: { hours: 3 }, updatedAt: new Date() }
    expect((await rulesNow(G)).hours).toBe(24)
  })
})

describe('settingStore', () => {
  it('drops only the keys named, and gives each caller its own copy', async () => {
    const { settingStore } = await import('../../../server/utils/settingStore')
    const s = settingStore<{ n: number }>(1000)
    let n = 0
    const read = async () => ({ n: ++n })
    const a = await s.get('a', read)
    await s.get('b', read)
    a.n = 99
    s.drop(k => k === 'b')
    expect(await s.get('a', read)).toEqual({ n: 1 })
    expect(await s.get('b', read)).toEqual({ n: 3 })
    expect(await s.get('a', read, true)).toEqual({ n: 4 })
  })

  // Reads of the table alone: `retentionPeriods.ts` keeps what `rulesEras()` gave, which no page is made from
  it('is what every platform setting is kept in: a cache of its own would miss a save again', () => {
    const ownCache = (code: string) => /from\(platformSetting\)/.test(code) && /(let|const) \w+(: [^=\n]*)? = (null|new Map)/.test(code) && /Date\.now\(\) - \w+\.at/.test(code)
    // What the last one looked like (#1135): with none left, this is what shows the search still sees them
    expect(ownCache('let cached: { at: number, value: Row } | null = null\nif (cached && Date.now() - cached.at < 15_000) return cached.value\nawait db.select().from(platformSetting)')).toBe(true)
    const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'server', 'layers'], { encoding: 'utf8' }).split('\n').filter(f => /server\/utils\/.*\.ts$/.test(f))
    expect(files.length).toBeGreaterThan(50)
    expect(files.filter(f => ownCache(readFileSync(f, 'utf8')))).toEqual([])
  })
})
