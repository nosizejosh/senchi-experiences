/**
 * Finds the numbers in server and shared code that could be business rules
 * (#650, D267), for tests/unit/docs/business-rules.test.ts:
 *
 * - named constants (UPPER_CASE) whose value is a number, or an object or
 *   array holding one (strings and comments aside);
 * - spans of time written inline (`24 * HOUR`, `10 * 60_000`,
 *   `interval '3 days'`), counted per file.
 *
 * Every one must be listed in docs/code/55-business-rules.md: as a setting, a
 * rule still to move, a fixed guarantee (D193) or a technical limit.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

export function ruleFiles(root = '.') {
  const roots = [join(root, 'server'), ...readdirSync(join(root, 'layers')).flatMap(l => ['server', 'shared'].map(d => join(root, 'layers', l, d)))]
  const files = []
  const walk = (d) => {
    let names
    try { names = readdirSync(d) }
    catch { return }
    for (const f of names) {
      const p = join(d, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.ts$/.test(p) && !/\.d\.ts$/.test(p)) files.push(p)
    }
  }
  roots.forEach(walk)
  return files.map(f => f.replace(/\\/g, '/').replace(/^\.\//, '')).sort()
}

const HEAD = /^(?:export )?const ([A-Z][A-Z0-9_]+)\b[^=]*=\s*(.*)$/
const strip = s => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, "''")
  // A template string left open on this line, a line comment, and regular expressions
  .replace(/`[^`]*$/, "''")
  .replace(/\/\/.*$/gm, '')
  .replace(/(^|[(,=[:!&|?]\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+\/[dgimsuy]*/gm, '$1/re/')
const NUMBER = /(?<![\w.])-?\d[\d_]*(?:\.\d+)?(?![\w])/

/** UPPER_CASE constants holding a number: [{ file, line, name }] */
export function ruleConstants(file, text) {
  const lines = text.split('\n')
  const out = []
  for (let i = 0; i < lines.length; i++) {
    const m = HEAD.exec(lines[i])
    if (!m) continue
    let init = m[2]
    // Follow an object, array or call to its close
    let depth = 0
    const count = s => { for (const c of strip(s)) { if ('{[('.includes(c)) depth++; else if ('}])'.includes(c)) depth-- } }
    count(init)
    for (let j = i + 1; depth > 0 && j < lines.length; j++) { init += `\n${lines[j]}`; count(lines[j]) }
    // Functions and patterns aren't rules
    if (/^\/[^/*]/.test(init.trim()) || /^new RegExp\b/.test(init.trim())) continue
    if (/^\(?[\w\s,:<>[\]|?]*\)?\s*=>/.test(init.trim()) || /^(?:async\s+)?function\b/.test(init.trim())) continue
    if (NUMBER.test(strip(init))) out.push({ file, line: i + 1, name: m[1] })
  }
  return out
}

const SPAN = /\b\d[\d_]*\s*\*\s*(?:60_000|3_600_000|3600_000|86_400_000|HOUR|DAY|DAY_MS|MINUTE)\b|interval\s+'\d+\s+(?:minute|hour|day|week|month|year)s?'/g

/** Inline spans of time in a file, in code and SQL (comments aside) */
export const inlineSpans = text => (text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').match(SPAN) ?? []).length

export function scanRules(root = '.') {
  const constants = []
  const spans = {}
  for (const f of ruleFiles(root)) {
    const text = readFileSync(join(root, f), 'utf8')
    constants.push(...ruleConstants(f, text))
    const n = inlineSpans(text)
    if (n) spans[f] = n
  }
  return { constants, spans }
}
