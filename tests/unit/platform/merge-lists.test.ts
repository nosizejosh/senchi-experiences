/**
 * Lists that many chats add to (#1290): one entry a line, in alphabetical
 * order, each ending in a comma, so two additions land on their own lines and
 * git merges them without help.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (f: string) => readFileSync(join(__dirname, '../../..', f), 'utf8').replace(/\r\n/g, '\n')

/** The lines between the one that opens a list and the one that closes it, comments and blanks left out */
export function entries (code: string, opens: RegExp) {
  const lines = code.split('\n')
  const start = lines.findIndex(l => opens.test(l))
  if (start < 0 || !/[[{]\s*$/.test(lines[start]!)) return null
  const end = lines.findIndex((l, i) => i > start && /^\s*[\]}]/.test(l))
  return lines.slice(start + 1, end).map(l => l.trim()).filter(l => l && !l.startsWith('//'))
}

/** What is wrong with a list: two entries on a line, a line with no comma, or out of order */
export function wrong (list: string[], name = (l: string) => l) {
  const errors = list.filter(l => !/^('[^']*'|`[^`]*`|(\.\.\.)?[\w.()]+)(:.*)?,$/.test(l)).map(l => `not one entry ending in a comma: ${l.slice(0, 80)}`)
  const names = list.map(name)
  names.forEach((n, i) => { if (i && n < names[i - 1]!) errors.push(`${n} comes after ${names[i - 1]}`) })
  return errors
}

const bare = (l: string) => l.replace(/^\.\.\./, '').replace(/^['`]/, '').replace(/['`]?,$/, '')

const LISTS: [file: string, opens: RegExp][] = [
  ['server/utils/ruleGroups.ts', /^const GROUPS\b/],
  ['tests/unit/platform/rule-settings.test.ts', /^const GROUPS\b/],
  ['scripts/lib/backoffice-pages.mjs', /^export const BACKOFFICE_PAGES\b/],
  ['scripts/lib/backoffice-pages.mjs', /^export const RECORD_PAGES\b/],
  ['scripts/lib/backoffice-pages.mjs', /^export const PARTNER_PAGES\b/],
  ['scripts/lib/backoffice-pages.mjs', /^export const SKIPPED\b/]
]

describe('lists that merge by themselves', () => {
  it('knows a list it should refuse', () => {
    expect(entries('const X = [a, b]', /^const X\b/)).toBeNull()
    expect(wrong(['A,', 'B, C,'])).toHaveLength(1)
    expect(wrong(['B,', 'A,'], bare)).toEqual(['A comes after B'])
    expect(wrong(['\'/a\',', '\'/b\''], bare)).toHaveLength(1)
  })

  it.each(LISTS)('%s: %s is one entry a line, in order', (file, opens) => {
    const list = entries(read(file), opens)
    expect(list, 'open the list on a line of its own').not.toBeNull()
    expect(wrong(list!, bare)).toEqual([])
  })

  it('the rule groups are imported in order too: an import added at the end would clash', () => {
    const froms = read('server/utils/ruleGroups.ts').split('\n').filter(l => /^import \{/.test(l)).map(l => l.split(' from ')[1]!)
    expect(froms).toEqual([...froms].sort())
  })
})
