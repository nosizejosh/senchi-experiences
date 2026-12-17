/**
 * A link's address can't leave its href attribute (#502): the manual's and
 * What's new's renderers, as #500 did for test plans.
 */
import { describe, expect, it } from 'vitest'
import { renderManualPage } from '../../../layers/manual/server/lib/manualDoc'
import { parseReleases } from '../../../layers/manual/server/lib/releases'

const attack = [
  '[x](https://a"onmouseover="alert(1))',
  '[x](https://a\'onmouseover=\'alert(1))',
  '[x](<https://a b onmouseover=alert(1)>)'
]

const manual = (line: string) => renderManualPage('docs/manual/01-x.md', `---\ntitle: X\norder: 1\naudience: [host]\n---\n\n## H\n\n${line}\n`, []).html
const news = (line: string) => parseReleases(`# Unreleased\n\n## Unreleased\n\n**Help** <!-- for: everyone -->\n- ${line}\n`)[0]!.groups.map(g => g.html).join('')

describe('link addresses stay inside href (#502)', () => {
  for (const [name, render] of [['manual', manual], ['What\'s new', news]] as const) {
    for (const md of attack) {
      it(`${name}: ${md}`, () => {
        const html = render(md)
        expect(html).not.toMatch(/<a [^>]*\son\w+=/i)
        expect(html).not.toMatch(/<a [^>]*href="[^"]*[\s'][^"]*"/)
        // Every attribute value that is left is one the renderer wrote
        for (const a of html.matchAll(/<a ([^>]*)>/g)) expect(a[1]).toMatch(/^href="[^"'\s<>]*" target="_blank" rel="noopener"$/)
      })
    }
    it(`${name}: a plain web link still opens in a new tab`, () => {
      expect(render('[docs](https://example.com/a?b=1&c=2)')).toContain('<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener">docs</a>')
    })
  }
})
