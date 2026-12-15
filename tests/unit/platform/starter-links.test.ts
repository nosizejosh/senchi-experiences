/**
 * No link back to the starter template or its documentation (#371): the back
 * office's menus point to our manual (D92), the Test Lab and our contact
 * address. Fails on ui.nuxt.com, nuxt-ui-templates or github.com in any file
 * the browser runs, apart from the exemptions below, each with its reason.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { feedbackHref } from '../../../layers/shell/app/utils/feedback'

const root = join(__dirname, '../../..')

const EXEMPT: Record<string, string> = {
  'layers/testlab/app/components/testlab/ReviewPanel.vue': 'links an accepted tester failure to its issue in our own repository (sys-admins only, #283)'
}
const STARTER = /ui\.nuxt\.com|nuxt-ui-templates|github\.com/

export function starterLinks (source: string) {
  return source.split('\n').map((l, i) => ({ line: i + 1, text: l.trim() })).filter(l => STARTER.test(l.text))
}

function browserFiles () {
  const out: string[] = []
  const walk = (dir: string) => {
    let names: string[]
    try { names = readdirSync(dir) } catch { return }
    for (const n of names) {
      const p = join(dir, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(vue|ts|js|mjs|json)$/.test(n)) out.push(p)
    }
  }
  walk(join(root, 'app'))
  walk(join(root, 'i18n'))
  for (const l of readdirSync(join(root, 'layers'))) walk(join(root, 'layers', l, 'app'))
  return out
}

describe('no starter links in the app (#371)', () => {
  it('finds the app files, the user menu and the sidebar among them', () => {
    const files = browserFiles().map(f => relative(root, f).replaceAll('\\', '/'))
    expect(files).toContain('layers/shell/app/components/UserMenu.vue')
    expect(files).toContain('layers/shell/app/layouts/admin.vue')
  })

  it('no file links to ui.nuxt.com, nuxt-ui-templates or github.com', () => {
    const found = browserFiles()
      .map(f => ({ file: relative(root, f).replaceAll('\\', '/'), hits: starterLinks(readFileSync(f, 'utf8')) }))
      .filter(f => f.hits.length && !EXEMPT[f.file])
      .flatMap(f => f.hits.map(h => `${f.file}:${h.line}  ${h.text}`))
    expect(found, 'Point menus at /admin/<org>/help, /lab or the contact address instead').toEqual([])
  })

  it('catches the starter\'s links', () => {
    expect(starterLinks(`to: 'https://github.com/nuxt-ui-templates/dashboard',`)).toHaveLength(1)
    expect(starterLinks(`to: 'https://ui.nuxt.com/docs/getting-started'`)).toHaveLength(1)
    expect(starterLinks('to: `/admin/${slug}/help`')).toHaveLength(0)
  })
})

describe('Feedback stays in our app (#371, D110)', () => {
  const base = { path: '/admin/senchi/catalogue', helpPath: '/admin/senchi/help' }
  it('sends a tester to the Test Lab', () => {
    expect(feedbackHref({ ...base, tester: true, contactEmail: 'hello@82brands.example' })).toBe('/lab')
  })
  it('emails anyone else, with the page in the subject', () => {
    expect(feedbackHref({ ...base, tester: false, contactEmail: 'hello@82brands.example' }))
      .toBe('mailto:hello@82brands.example?subject=Feedback%3A%20%2Fadmin%2Fsenchi%2Fcatalogue')
  })
  it('opens Help when no usable contact address is set', () => {
    expect(feedbackHref({ ...base, tester: false, contactEmail: '' })).toBe('/admin/senchi/help')
    expect(feedbackHref({ ...base, tester: false, contactEmail: 'a@b.c?bcc=x@y.z' })).toBe('/admin/senchi/help')
  })
})
