import { Marked } from 'marked'

/**
 * Markdown from docs/test-plans to HTML for the Test Lab (#484, D158), shown
 * with v-html. The files come from the repository, but they are written by
 * many pull requests, so nothing in them may run: raw HTML and images show as
 * text, a link opens only an http(s) address, and every address and text is
 * escaped, quotes included, so it can't leave its attribute.
 */
const escapePlanHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const marked = new Marked({
  gfm: true,
  renderer: {
    link({ href, tokens }) {
      const inner = this.parser.parseInline(tokens)
      // Web links open in a new tab; links to other files in the repository stay words (as in the manual, D91)
      return /^https?:\/\/[^\s"'<>]+$/.test(href) ? `<a href="${escapePlanHtml(href)}" target="_blank" rel="noopener">${inner}</a>` : `<span>${inner}</span>`
    },
    html({ text }) {
      return escapePlanHtml(text)
    },
    image({ text }) {
      return escapePlanHtml(text)
    }
  }
})

export const renderPlanMd = (md: string) => md.trim() ? (marked.parse(md, { async: false }) as string).trim() : ''
