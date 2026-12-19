/**
 * #436 guard (D136): each docs/manual/NN-*.md prefix is used once and matches
 * the page's `order` frontmatter. Two pages were both numbered 17 and nothing
 * caught it.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(__dirname, '../../../docs/manual')

/** Pages named NN-something.md, with the number in the name and the `order` in the frontmatter. */
export function manualPages(files: Record<string, string>) {
  return Object.entries(files)
    .filter(([name]) => /^\d+-.+\.md$/.test(name))
    .map(([name, text]) => ({
      name,
      prefix: Number(name.match(/^(\d+)-/)![1]),
      order: Number(text.match(/^---\n[\s\S]*?^order:\s*(\d+)\s*$[\s\S]*?^---/m)?.[1] ?? NaN),
    }))
}

/** What is wrong with the pages, one plain sentence each. */
export function numberProblems(pages: ReturnType<typeof manualPages>) {
  const problems: string[] = []
  const byPrefix = new Map<number, string[]>()
  for (const p of pages) byPrefix.set(p.prefix, [...(byPrefix.get(p.prefix) ?? []), p.name])
  for (const [prefix, names] of byPrefix) {
    if (names.length > 1) problems.push(`number ${prefix} is used by ${names.join(' and ')}`)
  }
  for (const p of pages) {
    if (Number.isNaN(p.order)) problems.push(`${p.name} has no numeric order in its frontmatter`)
    else if (p.order !== p.prefix) problems.push(`${p.name} has order ${p.order}, not ${p.prefix}`)
  }
  return problems
}

describe('manual page numbers (#436)', () => {
  const files = Object.fromEntries(readdirSync(dir).filter(n => n.endsWith('.md')).map(n => [n, readFileSync(join(dir, n), 'utf8')]))

  it('every page number is used once and matches its order', () => {
    expect(numberProblems(manualPages(files))).toEqual([])
  })

  it('finds a repeated number and a mismatched order', () => {
    const page = (order: number) => `---\ntitle: "x"\norder: ${order}\n---\n`
    const problems = numberProblems(manualPages({
      '17-ai-and-agents.md': page(17),
      '17-bookings.md': page(17),
      '18-payouts.md': page(19),
    }))
    expect(problems).toEqual([
      'number 17 is used by 17-ai-and-agents.md and 17-bookings.md',
      '18-payouts.md has order 19, not 18',
    ])
  })
})
