/**
 * The in-app manual (#332, D91, D92): pages are `docs/manual/*.md`, the only
 * place the manual is written. Each starts with frontmatter:
 *
 *   ---
 *   title: Reporting a test
 *   order: 14
 *   audience: [tester]
 *   ---
 *
 * Sys-admins read every page; anyone else reads the pages whose audience
 * includes one of theirs. A page with no audience is for sys-admins only, so
 * a new page is never shown to testers by mistake. Pure functions: the
 * server reads the files (server assets) and decides who is asking.
 */
import { Marked } from 'marked'
import { headingSlug, parseFeatureMap } from '../../../shared/shared/utils/featureMap'

export const AUDIENCES = ['tester', 'host', 'partner', 'sys-admin'] as const
export type Audience = typeof AUDIENCES[number]

export interface ManualHeading { id: string, text: string, level: number, description: string }
export interface ManualPage {
  slug: string
  file: string
  title: string
  order: number
  audience: Audience[]
  /** First paragraph, plain text: shown on the help home and searched */
  description: string
  headings: ManualHeading[]
  /** HTML with manual links as `href="manual:<slug>#<anchor>"`, resolved per reader by `htmlFor()` */
  html: string
}

/** `12-test-lab.md` → `test-lab` */
export const manualSlug = (file: string) => file.replace(/^.*\//, '').replace(/\.md$/, '').replace(/^\d+-/, '')

const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').trim()

export function parseFrontmatter(md: string) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  const data: { title?: string, order?: number, audience: Audience[] } = { audience: [] }
  if (!m) return { data, body: md }
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*)$/)
    if (!kv) continue
    const [, key, raw] = kv
    const value = raw!.trim()
    if (key === 'title') data.title = value.replace(/^["']|["']$/g, '')
    if (key === 'order' && /^\d+$/.test(value)) data.order = Number(value)
    if (key === 'audience') {
      const list = value.replace(/^\[|\]$/g, '').split(',').map(s => s.trim()).filter(Boolean)
      data.audience = list.filter((a): a is Audience => (AUDIENCES as readonly string[]).includes(a))
    }
  }
  return { data, body: md.slice(m[0].length) }
}

/** Renders one page. `files` are every manual file name, so links between pages can be recognised */
export function renderManualPage(file: string, md: string, files: string[]): ManualPage {
  const { data, body } = parseFrontmatter(md)
  const known = new Set(files.map(f => f.replace(/^.*\//, '')))
  const headings: ManualHeading[] = []
  let h1 = ''
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens)
        const text = plain(inner)
        if (depth === 1) { h1 ||= text; return '' }
        const id = headingSlug(text)
        headings.push({ id, text, level: depth, description: '' })
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`
      },
      link({ href, tokens }) {
        const inner = this.parser.parseInline(tokens)
        if (/^https?:\/\//.test(href)) return `<a href="${href}" target="_blank" rel="noopener">${inner}</a>`
        const m = href.match(/^(?:\.\/)?([\w-]+\.md)(?:#([\w-]+))?$/)
        if (m && known.has(m[1]!)) return `<a href="manual:${manualSlug(m[1]!)}${m[2] ? `#${m[2]}` : ''}">${inner}</a>`
        // Anything else (code docs, decisions, files outside the manual) isn't in the app: keep the words
        return `<span>${inner}</span>`
      }
    }
  })
  const html = marked.parse(body, { async: false }) as string
  // Each section's first paragraph is its description, for search
  const sections = html.split(/<h[23] id="/)
  sections.slice(1).forEach((s, i) => {
    const p = s.match(/<p>([\s\S]*?)<\/p>/)
    headings[i]!.description = p ? plain(p[1]!).slice(0, 200) : ''
  })
  const first = sections[0]!.match(/<p>([\s\S]*?)<\/p>/)
  const number = file.match(/(?:^|\/)(\d+)-/)
  return {
    slug: manualSlug(file),
    file,
    title: data.title ?? (h1.replace(/^\d+\s+/, '') || manualSlug(file)),
    order: data.order ?? (number ? Number(number[1]) : 999),
    audience: data.audience,
    description: first ? plain(first[1]!).slice(0, 240) : '',
    headings,
    html
  }
}

/** Sys-admins read everything; others read pages whose audience includes one of theirs */
export function canRead(page: Pick<ManualPage, 'audience'>, readers: Set<Audience>) {
  return readers.has('sys-admin') || page.audience.some(a => readers.has(a))
}

/**
 * A page's HTML for one reader: links to pages they may read point at the
 * sibling route (`./<slug>`), links to pages they may not become plain words,
 * so a tester's page never names where a sys-admin page lives.
 */
export function htmlFor(page: ManualPage, readable: Set<string>) {
  return page.html.replace(/<a href="manual:([\w-]+)(#[\w-]+)?">([\s\S]*?)<\/a>/g, (_, slug: string, hash: string | undefined, inner: string) =>
    readable.has(slug) ? `<a href="./${slug}${hash ?? ''}">${inner}</a>` : `<span>${inner}</span>`)
}

/**
 * The manual section for a page of the app (the "?" button), from the
 * feature map's Manual column: the first row naming this route whose manual
 * page the reader may open.
 */
export function manualFor(route: string, featureMapMd: string, readable: Set<string>) {
  for (const row of parseFeatureMap(featureMapMd).rows) {
    if (!row.routes.includes(route)) continue
    for (const m of row.manual) {
      const slug = manualSlug(m.file)
      if (readable.has(slug)) return { slug, anchor: m.anchor }
    }
  }
  return null
}
