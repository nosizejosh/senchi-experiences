#!/usr/bin/env node
/**
 * Keeps docs/test-plans/numbers.json: every test number each area has ever
 * published (#484, D156). Testers and Josh report failures by number, so a
 * number is never used for a different test: a test that goes stays in its
 * file as "### A3. Title · retired". The unit test fails when a file has a
 * number this list lacks, or lacks one it has.
 *
 *   node scripts/test-plan-numbers.mjs   ← after adding tests: adds the new numbers, never removes any
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(import.meta.dirname, '../docs/test-plans')
const file = join(dir, 'numbers.json')
const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
let added = 0
for (const f of readdirSync(dir).filter(f => f.endsWith('.md') && f !== 'README.md').sort()) {
  const area = f.replace(/\.md$/, '')
  const numbers = [...readFileSync(join(dir, f), 'utf8').matchAll(/^### (\S+?)\. /gm)].map(m => m[1])
  const list = known[area] ?? []
  for (const n of numbers) if (!list.includes(n)) { list.push(n); added++ }
  known[area] = list
}
const sorted = Object.fromEntries(Object.keys(known).sort().map(k => [k, known[k]]))
writeFileSync(file, `${JSON.stringify(sorted, null, 1).replace(/\[\n\s+([^\]]*?)\n\s*\]/g, (_, inner) => `[${inner.replace(/\n\s+/g, ' ')}]`)}\n`)
console.log(`docs/test-plans/numbers.json: ${added} new number${added === 1 ? '' : 's'}`)
