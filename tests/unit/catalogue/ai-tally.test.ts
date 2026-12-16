/**
 * API and MCP calls counted in memory and written once a minute (#414, D153):
 * one row per month, kind and assistant, nothing written per call, and
 * nothing lost when a write fails.
 */
import { describe, expect, it } from 'vitest'
import { aiTally, type AiCount } from '../../../layers/catalogue/server/utils/aiTally'

const at = (iso: string) => new Date(iso)

describe('the in-memory tally', () => {
  it('adds up calls by month, kind and assistant, and writes nothing until flushed', async () => {
    const writes: AiCount[][] = []
    const t = aiTally(async rows => { writes.push(rows) })
    for (let i = 0; i < 120; i++) t.add('api', 'chatgpt.com', at('2026-12-15T10:00:00Z'))
    t.add('api', 'claude.ai', at('2026-12-15T10:00:00Z'))
    t.add('mcp', 'claude.ai', at('2026-12-31T23:59:59Z'))
    t.add('mcp', 'claude.ai', at('2027-01-01T00:00:00Z'))
    expect(writes).toEqual([])
    await t.flush()
    expect(writes).toHaveLength(1)
    expect(writes[0]).toEqual([
      { month: '2026-12-01', kind: 'api', client: 'chatgpt.com', n: 120 },
      { month: '2026-12-01', kind: 'api', client: 'claude.ai', n: 1 },
      { month: '2026-12-01', kind: 'mcp', client: 'claude.ai', n: 1 },
      { month: '2027-01-01', kind: 'mcp', client: 'claude.ai', n: 1 }
    ])
    expect(t.pending()).toEqual([])
  })

  it('a flush with nothing counted writes nothing', async () => {
    let n = 0
    const t = aiTally(async () => { n++ })
    await t.flush()
    expect(n).toBe(0)
  })

  it('a failed write keeps its counts, added to the ones since, for the next flush', async () => {
    let fail = true
    const writes: AiCount[][] = []
    const t = aiTally(async (rows) => {
      if (fail) throw new Error('database away')
      writes.push(rows)
    })
    t.add('api', 'other', at('2026-12-15T10:00:00Z'))
    t.add('api', 'other', at('2026-12-15T10:00:00Z'))
    await expect(t.flush()).rejects.toThrow('database away')
    expect(t.pending()).toEqual([{ month: '2026-12-01', kind: 'api', client: 'other', n: 2 }])
    t.add('api', 'other', at('2026-12-15T10:01:00Z'))
    fail = false
    await t.flush()
    expect(writes).toEqual([[{ month: '2026-12-01', kind: 'api', client: 'other', n: 3 }]])
  })

  it('calls counted while a write is under way go in the next one, never twice', async () => {
    const writes: AiCount[][] = []
    let release!: () => void
    const t = aiTally(rows => new Promise<void>((resolve) => { writes.push(rows.map(r => ({ ...r }))); release = resolve }))
    t.add('api', 'crawler', at('2026-12-15T10:00:00Z'))
    const first = t.flush()
    t.add('api', 'crawler', at('2026-12-15T10:00:01Z'))
    const second = t.flush()
    release()
    await first
    await new Promise(r => setTimeout(r, 0))
    release()
    await second
    expect(writes.map(w => w[0]!.n)).toEqual([1, 1])
  })
})
