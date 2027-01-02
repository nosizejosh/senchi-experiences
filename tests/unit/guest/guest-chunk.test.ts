/**
 * The files guest pages share (#827, #1081): `guest-chunk.ts` names modules by
 * their path, so one that is renamed or moved would quietly go back to being a
 * request of its own. And the back office's preload lists stay out of the
 * first script, without touching anybody else's.
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { groupFile, groupProblems, GUEST_GROUPS, guestGroup, isStaffPage, staffPreloads } from '../../../guest-chunk'

const root = resolve(__dirname, '../../..')
function files(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(join(root, dir))) {
    const p = `${dir}/${f}`
    if (statSync(join(root, p)).isDirectory()) files(p, out)
    else out.push(`/${p}`)
  }
  return out
}
const ours = files('layers')
const nuxts = files('node_modules/nuxt/dist')

describe('the files guest pages share', () => {
  it('every module named is there, by its own name', () => {
    const missing: string[] = []
    for (const [group, patterns] of Object.entries(GUEST_GROUPS)) for (const pattern of patterns) {
      const from = pattern.source.includes('nuxt\\/dist') ? nuxts : ours
      // `…/utils/(one|two|three)\.ts$`, a folder or two with its own list each: every name must match a file, or a package
      for (const list of pattern.source.matchAll(/\(([\w|-]+)\)/g)) for (const name of list[1]!.split('|')) {
        const found = pattern.source.endsWith(')\\/') ? existsSync(join(root, 'node_modules', name)) : from.some(f => pattern.test(f) && new RegExp(`/${name}\\.(?:ts|js)$`).test(f))
        if (!found) missing.push(`${group}: ${name}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('no module is in two of them', () => {
    const named = ours.filter(f => guestGroup(f))
    expect(named.length).toBeGreaterThan(50)
    for (const f of named) expect(Object.values(GUEST_GROUPS).filter(ps => ps.some(p => p.test(f))).length, f).toBe(1)
  })

  it('reads a path as Windows and Vite write it', () => {
    expect(guestGroup('C:\\app\\layers\\catalogue\\shared\\utils\\dayLayout.ts?v=1')).toBe('plan')
    expect(guestGroup('/app/layers/catalogue/shared/utils/dayLayoutCheck.ts')).toBeNull()
  })
})

describe('the files as they came out of the build', () => {
  const chunk = (fileName: string, name: string, moduleIds: string[], imports: string[] = []) => [fileName, { type: 'chunk', fileName, name, moduleIds, imports }] as const
  const shared = Object.keys(GUEST_GROUPS).map(g => chunk(`${g}.js`, groupFile(g), [`/layers/x/${g}.ts`], g === 'plan' ? ['place.js'] : []))
  const say = (...more: Array<readonly [string, object]>) => groupProblems(Object.fromEntries([...shared, ...more]) as never)

  it('lets the planner and a booking have `plan`, and any page the rest', () => {
    expect(say(
      chunk('p.js', 'index', ['/r/layers/catalogue/app/pages/plan/[theme]/index.vue'], ['plan.js']),
      chunk('b.js', 'x', ['/r/layers/booking/app/pages/booking/[code].vue'], ['plan.js']),
      chunk('g.js', 'x', ['/r/layers/groups/app/pages/g/[code].vue'], ['guest.js', 'days.js']),
      chunk('a.js', 'x', ['/r/layers/x/app/pages/admin/y.vue'], ['plan.js'])
    )).toEqual([])
  })

  it('names any other guest page that downloads `plan`, by however long a road (#1081: ten did)', () => {
    expect(say(chunk('g.js', 'x', ['/r/layers/groups/app/pages/g/[code].vue'], ['h.js']), chunk('h.js', 'h', ['/r/h.ts'], ['plan.js']))).toEqual([expect.stringMatching(/pages\/g\/\[code\]\.vue downloads all of `plan`/)])
  })

  it('names a component brought along, and a file that never came', () => {
    expect(say(chunk('days.js', groupFile('days'), ['/r/layers/x/app/components/Card.vue?vue&type=script']))).toEqual([expect.stringMatching(/`shared-days` has a component/)])
    expect(groupProblems({})).toHaveLength(Object.keys(GUEST_GROUPS).length)
  })
})

describe('the back office\'s files aren\'t listed in the first script', () => {
  const chunk = (fileName: string, moduleIds: string[], more = {}) => [fileName, { type: 'chunk', fileName, moduleIds, ...more }] as const
  const pages = Array.from({ length: 60 }, (_, n) => chunk(`a${n}.js`, [`/layers/x/app/pages/admin/[tenant_slug]/p${n}.vue`]))
  const others = [chunk('home.js', ['/app/pages/index.vue']), chunk('scout.js', ['/layers/field/app/pages/scout/[slug].vue']), chunk('host.js', ['/layers/booking/app/pages/host/[slug].vue'])]
  const shared = Object.keys(GUEST_GROUPS).map(g => chunk(`${g}.js`, [], { name: groupFile(g) }))
  const made = (bundle: Array<readonly [string, object]>) => {
    const p = staffPreloads()
    p.plugin.generateBundle.handler(null, Object.fromEntries([...bundle, ...shared]) as never)
    return p.resolveDependencies
  }

  it('drops them there and nowhere else', () => {
    const deps = made([chunk('e.js', [], { isEntry: true, name: 'entry' }), ...pages, ...others])
    expect(deps('a3.js', ['x.js'], { hostId: 'e.js' })).toEqual([])
    // From inside the back office they stay, and so do a guest's, the host app's and scout mode's
    expect(deps('a3.js', ['x.js'], { hostId: 'a4.js' })).toEqual(['x.js'])
    for (const f of ['home.js', 'scout.js', 'host.js']) expect(deps(f, ['x.js'], { hostId: 'e.js' }), f).toEqual(['x.js'])
  })

  it('stops the build when it no longer finds them', () => {
    expect(() => made(pages)).toThrow(/no entry/)
    expect(() => made([chunk('e.js', [], { isEntry: true, name: 'entry' }), ...others])).toThrow(/found 0/)
  })

  it('knows a back-office page by its folder, and there are some', () => {
    expect(ours.filter(isStaffPage).length).toBeGreaterThan(50)
    expect(isStaffPage('/layers/booking/app/pages/booking/[code].vue')).toBe(false)
  })
})
