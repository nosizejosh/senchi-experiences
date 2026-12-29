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

/** `scout`: sections kept on scouts' phones (#1196). No reader of the manual ever is one */
export const AUDIENCES = ['tester', 'host', 'partner', 'applicant', 'sys-admin', 'guest', 'scout'] as const
export type Audience = typeof AUDIENCES[number]
/**
 * Who "everyone" means in a `<!-- for: everyone -->` tag: the people with an
 * account. Guests (#334, D183) read only pages written for them, on /help, and
 * so does a business still applying to sell (#68): only pages that name it.
 */
export const STAFF_AUDIENCES: Audience[] = ['tester', 'host', 'partner', 'sys-admin']

export interface ManualHeading { id: string, text: string, level: number, description: string, audience?: Audience[] | null }
/**
 * A searchable part of a page (#666): its intro (anchor null) or one `##` or
 * `###` section, to the next heading of those levels, as plain text. Search
 * and Ask Help read these, never the HTML.
 */
export interface ManualBlock { anchor: string | null, heading: string, level: number, audience: Audience[] | null, text: string }
export interface ManualPage {
  slug: string
  file: string
  title: string
  order: number
  audience: Audience[]
  /** First paragraph, plain text: shown on the help home and searched */
  description: string
  headings: ManualHeading[]
  /** Parts of the page; a part with an audience is only for those readers (and sys-admins) */
  sections: Array<{ audience: Audience[] | null, html: string }>
  /** The page as searchable parts, each with who may see it (#666) */
  blocks: ManualBlock[]
  /** The whole page, for sys-admins. Manual links are `href="manual:<slug>#<anchor>"`, resolved per reader by `htmlFor()` */
  html: string
}

/** `12-test-lab.md` → `test-lab` */
export const manualSlug = (file: string) => file.replace(/^.*\//, '').replace(/\.md$/, '').replace(/^\d+-/, '')

/** Block ends become line breaks, so sentences and list items stay apart in the text */
export const textOf = (html: string) => plain(html.replace(/<\/(p|li|h\d|tr|pre|blockquote|div)>|<br\s*\/?>/g, '\n').replace(/<\/t[dh]>/g, ' · '))
  .replace(/[ \t]+/g, ' ').replace(/ ?\n[\s·]*/g, '\n').trim()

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

/** Raw HTML in a page is shown as text, never run (pages are ours, but nothing enforces what they hold) */
export const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * A web link as an anchor, or null. Only `http(s)://` addresses with no
 * quotes, spaces or angle brackets are linked, so an address can't leave its
 * `href` attribute (#502); the same rule as the test plans' (#500).
 */
export function webLink(href: string, inner: string) {
  if (!/^https?:\/\/[^\s"'<>]+$/.test(href)) return null
  return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${inner}</a>`
}

/** `<!-- for: host, partner -->` (or `everyone`) → its readers; anything else → null */
export function readersTag(line: string): Audience[] | null {
  const m = line.match(/<!--\s*for:\s*([^>]*?)\s*-->/)
  if (!m) return null
  const list = m[1]!.split(',').map(s => s.trim())
  return list.includes('everyone') ? [...STAFF_AUDIENCES] : list.filter((a): a is Audience => (AUDIENCES as readonly string[]).includes(a))
}

/**
 * Splits a page at its headings: a `##` or `###` heading carrying
 * `<!-- for: … -->` starts a section only those readers (and sys-admins) see,
 * running to the next heading at its level or above (D92). Other comments
 * are dropped.
 */
function splitByReaders(body: string) {
  const chunks: Array<{ audience: Audience[] | null, md: string }> = [{ audience: null, md: '' }]
  let tagged: { level: number } | null = null
  let fence = false
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const h = fence ? null : line.match(/^(#{1,6})\s/)
    if (h) {
      const level = h[1]!.length
      const tag = readersTag(line)
      if (tag || (tagged && level <= tagged.level)) {
        tagged = tag ? { level } : null
        chunks.push({ audience: tag, md: '' })
      }
    }
    chunks[chunks.length - 1]!.md += `${fence ? line : line.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+$/, '')}\n`
  }
  return chunks.filter(c => c.md.trim())
}

/** Renders one page. `files` are every manual file name, so links between pages can be recognised */
export function renderManualPage(file: string, md: string, files: string[]): ManualPage {
  const { data, body } = parseFrontmatter(md)
  const known = new Set(files.map(f => f.replace(/^.*\//, '')))
  let headings: ManualHeading[] = []
  let h1 = ''
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens)
        const text = plain(inner)
        if (depth === 1) { h1 ||= text; return '' }
        const id = headingSlug(text)
        // Sections and search list ## and ### only
        if (depth <= 3) headings.push({ id, text, level: depth, description: '' })
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`
      },
      link({ href, tokens }) {
        const inner = this.parser.parseInline(tokens)
        const web = webLink(href, inner)
        if (web) return web
        const m = href.match(/^(?:\.\/)?([\w-]+\.md)(?:#([\w-]+))?$/)
        if (m && known.has(m[1]!)) return `<a href="manual:${manualSlug(m[1]!)}${m[2] ? `#${m[2]}` : ''}">${inner}</a>`
        // Anything else (code docs, decisions, files outside the manual) isn't in the app: keep the words
        return `<span>${inner}</span>`
      },
      html({ text }) {
        return escapeHtml(text)
      }
    }
  })
  const allHeadings: ManualHeading[] = []
  const blocks: ManualBlock[] = []
  const sections = splitByReaders(body).map(({ audience, md }) => {
    headings = []
    const html = marked.parse(md, { async: false }) as string
    // Each section's first paragraph is its description, for search
    html.split(/<h[23] id="/).slice(1).forEach((s, i) => {
      const p = s.match(/<p>([\s\S]*?)<\/p>/)
      headings[i]!.description = p ? plain(p[1]!).slice(0, 200) : ''
    })
    allHeadings.push(...headings.map(h => ({ ...h, audience })))
    // Search reads each section's whole text, not only its first line (#666)
    for (const part of html.split(/(?=<h[23] id=")/)) {
      const h = part.match(/^<h([23]) id="([^"]*)">([\s\S]*?)<\/h[23]>/)
      const text = textOf(h ? part.slice(h[0].length) : part)
      if (h) blocks.push({ anchor: h[2]!, heading: plain(h[3]!), level: Number(h[1]), audience, text })
      else if (text) blocks.push({ anchor: null, heading: '', level: 1, audience, text })
    }
    return { audience, html }
  })
  const first = (sections.find(s => !s.audience)?.html ?? '').split(/<h[23] id="/)[0]!.match(/<p>([\s\S]*?)<\/p>/)
  const number = file.match(/(?:^|\/)(\d+)-/)
  const title = data.title ?? (h1.replace(/^\d+\s+/, '') || manualSlug(file))
  for (const b of blocks) if (!b.anchor) b.heading = title
  return {
    slug: manualSlug(file),
    file,
    title,
    order: data.order ?? (number ? Number(number[1]) : 999),
    audience: data.audience,
    description: first ? plain(first[1]!).slice(0, 240) : '',
    headings: allHeadings,
    sections,
    blocks,
    html: sections.map(s => s.html).join('')
  }
}

/** Sys-admins read everything; others read pages whose audience includes one of theirs */
export function canRead(page: Pick<ManualPage, 'audience'>, readers: Set<Audience>) {
  return readers.has('sys-admin') || page.audience.some(a => readers.has(a))
}

export const sees = (audience: Audience[] | null | undefined, readers: Set<Audience>) => !audience || readers.has('sys-admin') || audience.some(a => readers.has(a))

/** The parts written for this reader by name, and nothing else of the manual: links to its other pages become plain words (#1196) */
export const partsFor = (pages: ManualPage[], who: Audience): string =>
  pages.map(p => htmlFor({ ...p, sections: p.sections.filter(s => s.audience?.includes(who)) }, new Set(), new Set([who]))).join('')

/** The sections a reader sees in search and "On this page" */
export function headingsFor(page: ManualPage, readers: Set<Audience>) {
  return page.headings.filter(h => sees(h.audience, readers))
}

/**
 * A page's HTML for one reader: only the parts for them; links to pages
 * they may read point at the sibling route (`./<slug>`), links to pages they
 * may not become plain words, so a tester's page never names where a
 * sys-admin page lives.
 */
export function htmlFor(page: ManualPage, readable: Set<string>, readers: Set<Audience>) {
  return page.sections.filter(s => sees(s.audience, readers)).map(s => s.html).join('')
    .replace(/<a href="manual:([\w-]+)(#[\w-]+)?">([\s\S]*?)<\/a>/g, (_, slug: string, hash: string | undefined, inner: string) =>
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
