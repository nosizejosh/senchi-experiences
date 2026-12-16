#!/usr/bin/env node
/**
 * Keeps docs/test-plans/numbers.json (#484, D159): for each area, the plan's
 * name, every test number it has ever published, and the numbers retired.
 * Testers and Josh report failures by number, so a number always means the
 * same test: a test that goes stays in its file as "### A3. Title · retired"
 * and is never brought back, and the plan's name (its key in the Test Lab)
 * never changes. The unit test fails on a file that breaks any of these.
 *
 *   node scripts/test-plan-numbers.mjs   ← after adding or retiring tests; adds, never removes
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(import.meta.dirname, '../docs/test-plans')
const file = join(dir, 'numbers.json')
const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
let added = 0
for (const f of readdirSync(dir).filter(f => f.endsWith('.md') && f !== 'README.md').sort()) {
  const area = f.replace(/\.md$/, '')
  const md = readFileSync(join(dir, f), 'utf8')
  const entry = known[area] ?? { name: md.match(/^# (.+)$/m)?.[1]?.trim() ?? '', numbers: [], retired: [] }
  for (const m of md.matchAll(/^### (\S+?)\. (.*)$/gm)) {
    if (!entry.numbers.includes(m[1])) { entry.numbers.push(m[1]); added++ }
    if (/ · retired\s*$/.test(m[2]) && !entry.retired.includes(m[1])) entry.retired.push(m[1])
  }
  known[area] = entry
}
const line = a => `[${a.map(n => JSON.stringify(n)).join(', ')}]`
const body = Object.keys(known).sort().map(k => `  ${JSON.stringify(k)}: {\n    "name": ${JSON.stringify(known[k].name)},\n    "numbers": ${line(known[k].numbers)},\n    "retired": ${line(known[k].retired)}\n  }`).join(',\n')
writeFileSync(file, `{\n${body}\n}\n`)
console.log(`docs/test-plans/numbers.json: ${added} new number${added === 1 ? '' : 's'}`)
