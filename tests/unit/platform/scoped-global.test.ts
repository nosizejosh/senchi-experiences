/**
 * In a scoped style Vue compiles `:global(html[x]) .y` to `html[x]` alone and
 * drops the rest, so a rule meant for .y hides or restyles the whole page
 * (#360, docs/learnings.md). The whole selector goes inside: `:global(html[x] .y)`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('no :global(…) is followed by more of the selector', () => {
  const files = ['layers', 'app'].flatMap(d => readdirSync(d, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.vue') && !f.includes('node_modules')).map(f => `${d}/${f}`))
  expect(files.length).toBeGreaterThan(100)
  const bad = files.flatMap(f => [...readFileSync(f, 'utf8').matchAll(/:global\((?:[^()]|\([^()]*\))*\)[ \t]*[^\s,{][^{\n]*\{/g)].map(m => `${f}: ${m[0]}`))
  expect(bad).toEqual([])
})
