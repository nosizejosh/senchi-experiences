// @vitest-environment node
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { SYSTEM_GROUPS, systemGroupFor } from '../../layers/shared/app/utils/systemPages'

// #296: the System tab bar and the sidebar read one list; every System page must be on it
const root = join(__dirname, '../../layers')
const files = readdirSync(root).flatMap((layer) => {
  try {
    return readdirSync(join(root, layer, 'app/pages/admin/[tenant_slug]/system')).filter(f => f.endsWith('.vue')).map(f => f.replace(/\.vue$/, ''))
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
