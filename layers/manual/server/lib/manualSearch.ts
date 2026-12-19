/**
 * Searching the whole manual (#666): every section's text, not only its
 * title and first line, so "how do I refund a guest" finds the refunds
 * section. No AI and no index on disk: the manual is small (about 37,000
 * words) and is held in memory once per server start. Pure functions; the
 * server decides who is reading (`readableBlocks()`), and Ask Help (part 2)
 * picks its sections with the same ranking.
 */
import { canRead, sees, type Audience, type ManualPage } from './manualDoc'

/** Words that carry no meaning in a question ("how do I …") */
const STOP = new Set(('a an and are as at be by can could do does did for from get got had has have how i if in into is it its me my no not '
  + 'of on or our should so than that the their them then there these they this those to us was we were what when where which who '
  + 'why will with would you your yours about up out just want need')
  .split(' '))

/** Lower case, accents off, words of letters and digits */
export function words(text: string): string[] {
  return text.normalize('NFKD').replace(/[\u0300-\u036F]/g, '').toLowerCase().replace(/['’]s\b/g, '').match(/[a-z0-9]+/g) ?? []
}

/** A light English stemmer: refunds, refunded and refunding are all "refund"; cancelled and cancelling "cancel" */
export function stem(w: string): string {
  if (w.length <= 3 || /^\d+$/.test(w)) return w
  const undouble = (s: string) => (/([b-df-hj-np-tv-z])\1$/.test(s) && !/(ll|ss|zz)$/.test(s.slice(-2)) ? s.slice(0, -1) : s.replace(/ll$/, 'l'))
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`
  if (w.endsWith('ing') && w.length > 5) return undouble(w.slice(0, -3))
  if (w.endsWith('ed') && w.length > 4) return undouble(w.slice(0, -2))
  if (/(ss|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2)
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) return w.slice(0, -1)
  return w
}

/** The words a question is searched by: stop words dropped (unless that leaves none), stemmed, each once */
export function queryTerms(q: string): string[] {
  const all = words(q).slice(0, 20)
  const kept = all.filter(w => !STOP.has(w))
  return [...new Set((kept.length ? kept : all).map(stem))]
}

export interface SearchBlock { slug: string, order: number, page: string, anchor: string | null, heading: string, text: string }
export interface SearchResult {
  slug: string
  anchor: string | null
  /** The page's title */
  page: string
  /** The section's heading (the page's title for its intro) */
  heading: string
  /** The sentence that matches best, plain text */
  sentence: string
  /** How many of the question's words the section has, of `terms` */
  matched: number
  terms: number
  score: number
}

/** The parts of the manual this reader may see: pages they may open, and in them only the sections for them (D92) */
export function readableBlocks(pages: ManualPage[], readers: Set<Audience>): SearchBlock[] {
  return pages.filter(p => canRead(p, readers)).flatMap(p => p.blocks.filter(b => sees(b.audience, readers))
    .map(b => ({ slug: p.slug, order: p.order, page: p.title, anchor: b.anchor, heading: b.heading, text: b.text })))
}

const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean)

/** A sentence cut to about `max` characters around its first matching word */
function trimAround(sentence: string, hit: number, max = 200) {
  if (sentence.length <= max) return sentence
  const start = Math.max(0, Math.min(hit - 60, sentence.length - max))
  const cut = sentence.slice(start, start + max)
  return `${start > 0 ? '…' : ''}${cut.replace(/^\S*\s/, start > 0 ? '' : '$&').replace(/\s\S*$/, '')}…`
}

/**
 * Ranks every block by how many of the question's words it has (anywhere in
 * the page title, heading or text); among those with as many, a rare word
 * ("refund") counts for more than a common one ("guest"), and more again in
 * the heading or said often; then the manual's order. `prefix` lets the last
 * word match the start of a longer one, for search as people type.
 */
export function searchBlocks(blocks: SearchBlock[], q: string, opts: { limit?: number, prefix?: boolean } = {}): SearchResult[] {
  const terms = queryTerms(q)
  if (!terms.length) return []
  const last = opts.prefix && /[a-z0-9]$/i.test(q.trim()) ? terms.at(-1)! : null
  const hits = (stems: string[], t: string) => stems.filter(s => s === t || (t === last && t.length >= 3 && s.startsWith(t))).length
  const out: SearchResult[] = []
  // The page's title counts a little for every section of it; the section's own heading counts most
  const stemmed = blocks.map(b => ({ title: words(b.page).map(stem), head: words(b.heading).map(stem), body: words(b.text).map(stem) }))
  // How rare each word is in what this reader may see
  const idf = new Map(terms.map(t => [t, Math.log((blocks.length + 1) / Math.max(1, stemmed.filter(x => hits(x.title, t) || hits(x.head, t) || hits(x.body, t)).length))]))
  const avgLen = stemmed.reduce((n, x) => n + x.body.length, 0) / Math.max(1, stemmed.length)
  blocks.forEach((b, i) => {
    const { title, head, body } = stemmed[i]!
    // BM25's saturation and length: a short section that says "refund" four times beats a long one that says it once
    const norm = 1.2 * (0.25 + 0.75 * body.length / Math.max(1, avgLen))
    let matched = 0
    let weight = 0
    for (const t of terms) {
      const h = hits(head, t)
      const n = hits(body, t)
      const p = hits(title, t)
      if (!h && !n && !p) continue
      matched++
      weight += idf.get(t)! ** 2 * ((h ? 1 : 0) + (p ? 0.3 : 0) + (n * 2.2) / (n + norm))
    }
    if (!matched) return
    // The sentence with the most of the words, rare ones counting more; the first such
    let best = { s: b.text.slice(0, 200), n: 0, at: 0 }
    for (const s of sentencesOf(b.text)) {
      const ws = words(s)
      const stems = ws.map(stem)
      const n = terms.filter(t => hits(stems, t)).reduce((sum, t) => sum + 1 + idf.get(t)!, 0)
      if (n > best.n) {
        const firstWord = ws[stems.findIndex(x => terms.some(t => x === t || (t === last && x.startsWith(t))))] ?? ''
        best = { s, n, at: Math.max(0, s.toLowerCase().indexOf(firstWord)) }
      }
    }
    out.push({
      slug: b.slug,
      anchor: b.anchor,
      page: b.page,
      heading: b.heading,
      sentence: best.n > 0 ? trimAround(best.s, best.at) : '',
      matched,
      terms: terms.length,
      score: matched * 1000 + Math.min(weight, 900) - i / 100000
    })
  })
  return out.sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 20)
}
