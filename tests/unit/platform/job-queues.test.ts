import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * pg-boss 12 dedupes a job by `singletonKey` only on a queue created with the
 * short, singleton, stately or exclusive policy, or with `singletonSeconds`
 * on the send. On a standard queue the key does nothing (#41's fresh review,
 * retro of batch 4). This fails any send that relies on a key that can't work.
 */
const root = join(__dirname, '../../..')
const files = (dir: string): string[] => {
  try {
    return readdirSync(join(root, dir)).flatMap((f) => {
      const p = join(dir, f)
      return statSync(join(root, p)).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []
    })
  }
  catch { return [] }
}
const all = ['server', ...readdirSync(join(root, 'layers')).map(l => `layers/${l}/server`)].flatMap(files)
const text = Object.fromEntries(all.map(f => [f, readFileSync(join(root, f), 'utf8')]))

/** Queues sent to with a singletonKey and no singletonSeconds, as `file: QUEUE` */
export function keyedSends(src: Record<string, string>) {
  return Object.entries(src).flatMap(([f, t]) => [...t.matchAll(/boss\.send\(\s*([A-Z_]+|'[^']+')\s*,[^;]*?singletonKey[^;]*?\)/g)]
    .filter(m => !/singletonSeconds/.test(m[0])).map(m => ({ file: relative(root, join(root, f)), queue: m[1]! })))
}
/** Queues created with a policy that dedupes */
export function dedupingQueues(src: Record<string, string>) {
  return new Set(Object.values(src).flatMap(t => [...t.matchAll(/createQueue\(\s*([A-Z_]+|'[^']+')\s*,\s*\{[^}]*policy:\s*'(short|singleton|stately|exclusive)'/g)].map(m => m[1]!)))
}

describe('job queues (pg-boss 12)', () => {
  it('finds the server code', () => expect(all.length).toBeGreaterThan(100))
  it('a send that dedupes by singletonKey goes to a queue whose policy dedupes', () => {
    const ok = dedupingQueues(text)
    expect(keyedSends(text).filter(s => !ok.has(s.queue)).map(s => `${s.file}: ${s.queue}`)).toEqual([])
  })
  it('catches a key on a standard queue', () => {
    const src = { 'a.ts': "await boss.send(Q, { id }, { singletonKey: id })", 'b.ts': 'await boss.createQueue(Q)' }
    expect(keyedSends(src).filter(s => !dedupingQueues(src).has(s.queue))).toHaveLength(1)
    expect(dedupingQueues({ 'b.ts': "await boss.createQueue(Q, { policy: 'stately' })" }).has('Q')).toBe(true)
  })
})
