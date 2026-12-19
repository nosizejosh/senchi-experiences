import { monthOf } from '../../shared/utils/aiTraffic'

/** What is counted and written: a month, a kind, an assistant's name and a number (D113) */
export interface AiCount { month: string, kind: string, client: string, n: number }

/**
 * Calls counted in memory and written in one go (#414, D153): `add()` costs a
 * map lookup, `flush()` hands everything counted since the last flush to
 * `write` (one row per month, kind and assistant) and starts again. A write
 * that fails puts its counts back for the next flush, so nothing is lost but
 * a process that dies first. Pure: the database write comes in as `write`.
 */
export function aiTally(write: (rows: AiCount[]) => Promise<void>) {
  let pending = new Map<string, AiCount>()
  let running: Promise<void> | null = null

  const put = (c: AiCount) => {
    const key = `${c.month}|${c.kind}|${c.client}`
    const had = pending.get(key)
    if (had) had.n += c.n
    else pending.set(key, { ...c })
  }

  return {
    /** One call, in the month it happened (Ghana time is UTC) */
    add(kind: string, client: string, now = new Date()) {
      put({ month: monthOf(now), kind, client, n: 1 })
    },
    /** What hasn't been written yet */
    pending: (): AiCount[] => [...pending.values()].map(c => ({ ...c })),
    /** Writes what is pending; one flush at a time, so two never write the same counts */
    async flush(): Promise<void> {
      while (running) await running.catch(() => {})
      if (!pending.size) return
      const rows = [...pending.values()]
      pending = new Map()
      running = write(rows).catch((e) => {
        for (const r of rows) put(r)
        throw e
      }).finally(() => { running = null })
      await running
    }
  }
}
