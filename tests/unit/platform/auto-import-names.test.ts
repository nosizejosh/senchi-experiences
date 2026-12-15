import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Nuxt auto-imports every name exported from these folders. When two files
 * export the same name, the build only warns "Duplicated imports" and quietly
 * uses one of them, so code that calls it may get a different function than
 * the one next to it (#440: two phone normalisers that disagreed). A name may
 * be exported once per side.
 */
const ROOT = join(import.meta.dirname, '../../..')
const bases = ['.', ...readdirSync(join(ROOT, 'layers')).map(l => join('layers', l))]

function filesIn(dir: string): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return []
  return readdirSync(abs, { withFileTypes: true })
    .filter(e => e.isFile() && /\.(ts|js|mjs)$/.test(e.name) && !e.name.endsWith('.d.ts'))
    .map(e => join(dir, e.name))
}

function exportedNames(file: string): string[] {
  const src = readFileSync(join(ROOT, file), 'utf8')
  const names = [...src.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]!)
  for (const m of src.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}(?!\s*from)/gm)) {
    for (const part of m[1]!.split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()?.replace(/^type\s+/, '').trim()
      if (name && name !== 'default') names.push(name)
    }
  }
  return names
}

function duplicates(dirs: string[]): string[] {
  const seen = new Map<string, string[]>()
  for (const base of bases) {
    for (const dir of dirs) {
      for (const file of filesIn(join(base, dir))) {
        for (const name of new Set(exportedNames(file))) seen.set(name, [...(seen.get(name) ?? []), file])
      }
    }
  }
  return [...seen].filter(([, files]) => files.length > 1).map(([name, files]) => `${name}: ${files.join(', ')}`)
}

describe('auto-imported names are unique (#440)', () => {
  it('in the app (shared, app utils and composables)', () => {
    expect(duplicates(['shared/utils', 'app/utils', 'app/composables'])).toEqual([])
  })
  it('on the server (shared and server utils)', () => {
    expect(duplicates(['shared/utils', 'server/utils'])).toEqual([])
  })
})
