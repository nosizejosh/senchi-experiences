// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { renderPlanMd } from '../../../layers/testlab/server/utils/planMarkdown'

/** Plans are shown with v-html (#484, D158): nothing in a plan file may run */
describe('rendering a plan', () => {
  it('keeps lists, tables, code and web links', () => {
    expect(renderPlanMd('1. Open `/lab`\n2. **Book**')).toBe('<ol>\n<li>Open <code>/lab</code></li>\n<li><strong>Book</strong></li>\n</ol>')
    expect(renderPlanMd('[Paystack](https://paystack.com/docs)')).toBe('<p><a href="https://paystack.com/docs" target="_blank" rel="noopener">Paystack</a></p>')
    expect(renderPlanMd('| a | b |\n| - | - |\n| 1 | 2 |')).toContain('<td>1</td>')
  })

  it('shows raw HTML and images as text, and a repository link as words', () => {
    expect(renderPlanMd('<script>alert(1)</script>')).not.toMatch(/<script/i)
    expect(renderPlanMd('Hi <img src=x onerror=alert(1)>')).not.toMatch(/<img/i)
    expect(renderPlanMd('![x](https://a/x.png)')).not.toMatch(/<img/i)
    expect(renderPlanMd('[the payouts plan](payouts.md)')).toBe('<p><span>the payouts plan</span></p>')
    expect(renderPlanMd('[x](javascript:alert(1))')).not.toMatch(/href/)
  })

  it('never lets an address leave its attribute', () => {
    for (const md of ['[x](https://a"onmouseover="alert(1))', 'https://a"onmouseover="alert(1)', "[x](https://a'onmouseover='alert(1))"]) {
      expect(renderPlanMd(md), md).not.toMatch(/<a [^>]*onmouseover/i)
    }
  })
})
