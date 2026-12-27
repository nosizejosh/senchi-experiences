/**
 * A check script doesn't read a query's rows by position after changing the order they come in
 * (#1024). `refund-lost-check` took `rows(…)[2]`, ordered by when each refund was made, then moved
 * one refund's `created_at` back by 11 minutes: the third row was then another refund, and the
 * check failed with nothing wrong in the code. Find a row by its id instead.
 *
 * It goes by the script's own SQL: the table and column a query orders by, and an UPDATE in the
 * same script that sets that column of that table. No script does today, and the three old
 * versions of refund-lost-check that did are caught.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(__dirname, '../../../scripts')

/** Each query kept under a name, read as `name[1]` or `(await name(…))[1]` or further, whose order this script changes */
export function movedRows(script: string): string[] {
  const out: string[] = []
  for (const [, name, , sql, order] of script.matchAll(/const (\w+) = ((?:async )?\([^)]*\) =>|async \w+ =>|\w+ =>|)(.{0,900}?)ORDER BY ([^`"')]+)/gi)) {
    if (!new RegExp(`(?:\\(await ${name}\\([^()]*(?:\\([^()]*\\)[^()]*)*\\)\\)|\\b${name})\\[[1-9]\\]`).test(script)) continue
    const tables: Record<string, string> = {}
    for (const [, table, alias] of sql!.matchAll(/\b(?:FROM|JOIN)\s+"?(\w+)"?(?:\s+(?!WHERE\b|ON\b|JOIN\b|LEFT\b|ORDER\b)(\w+))?/gi)) tables[alias ?? table!] = table!
    for (const by of order!.split(',').map(c => c.trim().split(/\s/)[0]!)) {
      const [table, column] = by.includes('.') ? [tables[by.split('.')[0]!], by.split('.')[1]!] : [Object.values(tables)[0], by]
      if (table && /^\w+$/.test(column) && new RegExp(`UPDATE ${table}\\b(?:\\s+\\w+)?\\s+SET [^\`"]*?\\b${column}\\s*=`, 'i').test(script)) out.push(`${name}: ${table}.${column}`)
    }
  }
  return out
}

describe('rows read by position (#1024)', () => {
  const rows = 'const rows = async ref => (await db.query(`SELECT r.id FROM payment_refund r JOIN payment p ON p.id = r.payment_id WHERE p.reference = $1 ORDER BY r.created_at`, [ref])).rows\n'
  const move = 'await db.query(`UPDATE payment_refund SET paystack_refund_id = NULL, created_at = now() - interval \'11 minutes\' WHERE id = $1`, [id])\n'
  it('sees the one it was written for', () => {
    expect(movedRows(`${rows}${move}const third = (await rows(a.reference))[2]`)).toEqual(['rows: payment_refund.created_at'])
  })
  it('leaves alone the first row, another table\'s column of that name, and an order nothing changes', () => {
    expect(movedRows(`${rows}${move}const first = (await rows(a.reference))[0]`)).toEqual([])
    expect(movedRows(`${rows}await db.query(\`UPDATE payment SET created_at = now()\`)\nconst third = (await rows(a.reference))[2]`)).toEqual([])
    expect(movedRows(`${rows}await db.query(\`UPDATE payment_refund SET status = 'failed'\`)\nconst third = (await rows(a.reference))[2]`)).toEqual([])
  })
  it('no check script does', () => {
    const found = readdirSync(dir).filter(f => f.endsWith('.mjs')).flatMap(f => movedRows(readFileSync(join(dir, f), 'utf8')).map(w => `scripts/${f}: ${w}`))
    expect(found, 'find the row by its id: this script changes the order it comes in').toEqual([])
  })
})
