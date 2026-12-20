/**
 * Guest help (#334, D183): the manual pages written for guests (`audience:
 * [guest]` in `docs/manual/`) become /help. Each page is a topic; each `##`
 * heading in it is a question with its own page, /help/<question>, and the
 * first paragraph under it is the answer (answer first, D34). The same files
 * stay in the back office's manual for sys-admins.
 *
 * Facts that live in code are written as placeholders and filled here, so
 * help never drifts from what the site does: `{{launch-terms}}` is the
 * launch cancellation terms in words. Pure functions, unit-tested in
 * tests/unit/manual/guest-help.test.ts.
 */
import { Marked } from 'marked'
import { headingSlug } from '../../../shared/shared/utils/featureMap'
import { LAUNCH_TERMS, termsLine, type RefundTier } from '../../../catalogue/shared/utils/cancellation'
import { escapeHtml, manualSlug, parseFrontmatter, readersTag } from './manualDoc'

/** The facts the placeholders read: settings (#659) the stores set before building, as built until then */
let facts: { launchTerms: RefundTier[] } = { launchTerms: LAUNCH_TERMS }

/** Sets the facts (the launch terms from System → Themes); answers their key, so each store knows when to build again */
export function setHelpFacts(next: { launchTerms: RefundTier[] }): string {
  facts = next
  return JSON.stringify(next)
}

/** The placeholders help pages may use, and what they become */
export const HELP_FACTS: Record<string, () => string> = {
  'launch-terms': () => termsLine(facts.launchTerms) ?? ''
}

/** Fills `{{name}}` from HELP_FACTS; an unknown name is left as it is (a unit test fails on it) */
export const fillHelpFacts = (md: string) => md.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (all, name: string) => HELP_FACTS[name]?.() ?? all)

export interface HelpQuestion {
  slug: string
  question: string
  /** The first paragraph, plain text: the answer in a sentence or two */
  answer: string
  /** The answer and its detail, as HTML */
  html: string
  /** The answer and its detail as plain words, for FAQPage */
  words: string
  /** Everything a search looks at, lower case */
  text: string
}
export interface HelpTopic { slug: string, title: string, blurb: string, order: number, questions: HelpQuestion[] }

const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/\s+/g, ' ').trim()

/** Links: the web in a new tab, our own pages (`/…`) as they are, anything else (manual, repository) as plain words */
const marked = new Marked({
  gfm: true,
  renderer: {
    link({ href, tokens }) {
      const inner = this.parser.parseInline(tokens)
      if (/^https:\/\//.test(href)) return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${inner}</a>`
      if (/^\/[\w\-/?=&#.]*$/.test(href) && !href.startsWith('//')) return `<a href="${href}">${inner}</a>`
      return `<span>${inner}</span>`
    },
    html({ text }) {
      return escapeHtml(text)
    },
    heading({ tokens }) {
      // Inside an answer, a heading is only a strong line
      return `<p><strong>${this.parser.parseInline(tokens)}</strong></p>\n`
    }
  }
})

/** One help page (a topic) from its file */
export function helpTopic(file: string, md: string): HelpTopic {
  const { data, body } = parseFrontmatter(md)
  const blurb = md.match(/^---[\s\S]*?\nblurb:\s*(.+)\n[\s\S]*?---/)?.[1]?.trim() ?? ''
  const questions: HelpQuestion[] = []
  // Split at each `## ` line; what comes before the first is the page's own intro (not shown). Help pages hold no code blocks.
  const parts = body.split(/^## +/m).slice(1)
  for (const part of parts) {
    const nl = part.indexOf('\n')
    // A section tagged for other readers (`<!-- for: sys-admin -->`, or `everyone`, which means people with an account) is never guest help
    const tag = readersTag(part.slice(0, nl < 0 ? undefined : nl))
    if (tag && !tag.includes('guest')) continue
    const question = part.slice(0, nl < 0 ? undefined : nl).replace(/<!--[\s\S]*?-->/g, '').trim()
    const rest = fillHelpFacts((nl < 0 ? '' : part.slice(nl + 1)).replace(/<!--[\s\S]*?-->/g, '')).trim()
    const html = (marked.parse(rest, { async: false }) as string).trim()
    const first = html.match(/<p>([\s\S]*?)<\/p>/)
    questions.push({
      slug: headingSlug(question),
      question,
      answer: first ? plain(first[1]!) : '',
      html,
      // A space where a block ends, so paragraphs don't run together; none where a link or bold ends
      words: plain(html.replace(/<\/(p|li|h\d)>/g, ' $&')),
      text: `${question} ${plain(html)}`.toLowerCase()
    })
  }
  return {
    slug: manualSlug(file).replace(/^help-/, ''),
    title: data.title ?? manualSlug(file),
    blurb,
    order: data.order ?? 999,
    questions
  }
}

/** Every guest page, in order; files whose audience doesn't include guest are left out */
export function guestHelp(files: Array<{ file: string, md: string }>): HelpTopic[] {
  return files
    .filter(f => parseFrontmatter(f.md).data.audience.includes('guest'))
    .map(f => helpTopic(f.file, f.md))
    .sort((a, b) => a.order - b.order)
}

/** Finds a question by its slug, with its topic */
export function findQuestion(topics: HelpTopic[], slug: string) {
  for (const topic of topics) {
    const q = topic.questions.find(x => x.slug === slug)
    if (q) return { topic, question: q }
  }
  return null
}

/** The words a search looks for: two letters or more, at most eight */
export const searchWords = (q: string) => q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1).slice(0, 8)

/** Topics with only the questions matching every word of `q`; topics with none are left out. No usable words: every topic */
export function searchHelp(topics: HelpTopic[], q: string): HelpTopic[] {
  const words = searchWords(q)
  if (!words.length) return topics
  return topics
    .map(t => ({ ...t, questions: t.questions.filter(x => words.every(w => x.text.includes(w))) }))
    .filter(t => t.questions.length)
}
