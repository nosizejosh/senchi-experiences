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

/**
 * A light English stemmer, the same for every form of a word: refund,
 * refunds, refunded and refunding are one; so are booking and bookings,
 * cancel and cancelled, archive and archived, change and changing. Plurals
 * first, then -ing or -ed, then a doubled last letter and a silent e.
 */
export function stem(w: string): string {
  if (w.length <= 2 || /^\d+$/.test(w)) return w
  let s = w
  if (s.endsWith('ies') && s.length > 4) s = `${s.slice(0, -3)}y`
  else if (/(ss|x|z|ch|sh)es$/.test(s)) s = s.slice(0, -2)
  else if (s.endsWith('s') && s.length > 3 && !/(ss|us|is)$/.test(s)) s = s.slice(0, -1)
  if (s.endsWith('ing') && s.length > 5) s = s.slice(0, -3)
  else if (s.endsWith('ed') && s.length > 3) s = s.slice(0, -2)
  if (s.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(s)) s = s.slice(0, -1)
  if (s.length > 2 && s.endsWith('e') && !s.endsWith('ee')) s = s.slice(0, -1)
  return s
}

/** The words a question is searched by: stop words dropped (unless that leaves none), stemmed, each once */
export function queryTerms(q: string): string[] {
  const all = words(q).slice(0, 20)
  const kept = all.filter(w => !STOP.has(w))
  return [...new Set((kept.length ? kept : all).map(stem))]
}

export interface SearchBlock { slug: string, order: number, page: string, anchor: string | null, heading: string, text: string, prepared?: Prepared }
/** A block's words and stems, made once per server start (the pages are held in memory) */
interface Prepared { title: string[], head: string[], body: string[], bodyWords: string[], headWords: string[], /** How often each stem occurs: a whole word's hits without a scan (#1248) */ headCount: Map<string, number>, bodyCount: Map<string, number>, /** Each sentence with its words and stems, for the sentence shown */ sentences: Array<{ s: string, raw: string[], stems: string[], count: Map<string, number> }> }
const counted = (stems: string[]) => { const m = new Map<string, number>(); for (const t of stems) m.set(t, (m.get(t) ?? 0) + 1); return m }
const preparedCache = new WeakMap<object, Prepared>()
function prepare(key: object, page: string, heading: string, text: string): Prepared {
  let p = preparedCache.get(key)
  if (!p) {
    const headWords = words(heading)
    const bodyWords = words(text)
    const [head, body] = [headWords.map(stem), bodyWords.map(stem)]
    const sentences = sentencesOf(text).map((sentence) => { const raw = words(sentence); const stems = raw.map(stem); return { s: sentence, raw, stems, count: counted(stems) } })
    p = { title: words(page).map(stem), head, body, headWords, bodyWords, headCount: counted(head), bodyCount: counted(body), sentences }
    preparedCache.set(key, p)
  }
  return p
}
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
    .map(b => ({ slug: p.slug, order: p.order, page: p.title, anchor: b.anchor, heading: b.heading, text: b.text, prepared: prepare(b, p.title, b.heading, b.text) })))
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
  // Typing: the last word as typed may be the start of a longer word ("refu", "cancell", "bookin")
  const typed = opts.prefix && /[a-z0-9]$/i.test(q.trim()) ? (words(q).at(-1) ?? '') : ''
  const last = typed && typed.length >= 3 ? stem(typed) : null
  const hitAt = (stems: string[], raw: string[], t: string, i: number) => stems[i] === t || (t === last && (stems[i]!.startsWith(t) || raw[i]!.startsWith(typed)))
  const scan = (stems: string[], raw: string[], t: string) => stems.reduce((n, _, i) => n + (hitAt(stems, raw, t, i) ? 1 : 0), 0)
  // A whole word is counted once per block when it is prepared; only the word being typed needs the scan for prefixes
  const hits = (stems: string[], raw: string[], t: string, count?: Map<string, number>) => count && t !== last ? (count.get(t) ?? 0) : scan(stems, raw, t)
  const out: SearchResult[] = []
  // The page's title counts a little for every section of it, in the weight only; the section's own heading counts most
  const prepared = blocks.map(b => b.prepared ?? prepare({}, b.page, b.heading, b.text))
  // How rare each word is in what this reader may see
  const idf = new Map(terms.map(t => [t, Math.log((blocks.length + 1) / Math.max(1, prepared.filter(x => hits(x.head, x.headWords, t, x.headCount) || hits(x.body, x.bodyWords, t, x.bodyCount)).length))]))
  const avgLen = prepared.reduce((n, x) => n + x.body.length, 0) / Math.max(1, prepared.length)
  blocks.forEach((b, i) => {
    const { title, head, body, headWords, bodyWords, headCount, bodyCount } = prepared[i]!
    // BM25's saturation and length: a short section that says "refund" four times beats a long one that says it once
    const norm = 1.2 * (0.25 + 0.75 * body.length / Math.max(1, avgLen))
    let matched = 0
    let weight = 0
    for (const t of terms) {
      const h = hits(head, headWords, t, headCount)
      const n = hits(body, bodyWords, t, bodyCount)
      const p = title.includes(t)
      // A word only in the page's title doesn't make a section a match: it would have no sentence to show
      if (!h && !n) continue
      matched++
      weight += idf.get(t)! ** 2 * ((h ? 1 : 0) + (p ? 0.3 : 0) + (n * 2.2) / (n + norm))
    }
    if (!matched) return
    // The sentence with the most of the words, rare ones counting more; the first such. A heading-only match shows the first sentence
    const { sentences } = prepared[i]!
    let best = { s: sentences[0]?.s ?? '', n: 0, at: 0 }
    for (const { s, raw, stems, count } of sentences) {
      const found = terms.filter(t => hits(stems, raw, t, count) > 0)
      const n = found.reduce((sum, t) => sum + 1 + idf.get(t)!, 0)
      if (n > best.n) {
        const k = stems.findIndex((_, j) => found.some(t => hitAt(stems, raw, t, j)))
        best = { s, n, at: Math.max(0, s.toLowerCase().indexOf(raw[k] ?? '')) }
      }
    }
    out.push({
      slug: b.slug,
      anchor: b.anchor,
      page: b.page,
      heading: b.heading,
      sentence: trimAround(best.s, best.at),
      matched,
      terms: terms.length,
      score: matched * 1000 + Math.min(weight, 900) - i / 100000
    })
  })
  return out.sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 20)
}
