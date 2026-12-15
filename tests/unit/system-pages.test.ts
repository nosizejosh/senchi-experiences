// @vitest-environment node
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { SYSTEM_GROUPS, systemGroupFor } from '../../layers/shared/app/utils/systemPages'

// #296: the System tab bar and the sidebar read one list; every System page must be on it
const root = join(__dirname, '../../layers')
const files = readdirSync(root).flatMap((layer) => {
  try {
    const dir = join(root, layer, 'app/pages/admin/[tenant_slug]/system')
    // A page is a .vue file, or a folder with its own index.vue (themes/ holds the list and each theme's editor, #124)
    return readdirSync(dir).filter(f => f.endsWith('.vue') || existsSync(join(dir, f, 'index.vue'))).map(f => f.replace(/\.vue$/, ''))
  }
  catch { return [] }
})

describe('System pages (#296)', () => {
  it('every page file is in one group, and every listed page has a file', () => {
    const listed = SYSTEM_GROUPS.flatMap(g => g.pages.map(p => p.path || 'index'))
    expect([...listed].sort()).toEqual([...new Set(files)].sort())
    expect(new Set(listed).size).toBe(listed.length)
  })
  it('finds the group of the page on screen', () => {
    expect(systemGroupFor(undefined).key).toBe('maintenance')
    expect(systemGroupFor('migration').key).toBe('maintenance')
    expect(systemGroupFor('test-lab').key).toBe('configuration')
  })
})
