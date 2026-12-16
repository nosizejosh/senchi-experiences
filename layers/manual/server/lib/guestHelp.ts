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
import { LAUNCH_TERMS, termsLine } from '../../../catalogue/shared/utils/cancellation'
import { escapeHtml, manualSlug, parseFrontmatter } from './manualDoc'

/** The placeholders help pages may use, and what they become */
export const HELP_FACTS: Record<string, () => string> = {
  'launch-terms': () => termsLine(LAUNCH_TERMS) ?? ''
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
  const text = fillHelpFacts(body.replace(/<!--[\s\S]*?-->/g, ''))
  const questions: HelpQuestion[] = []
  // Split at `## ` outside code fences; what comes before the first is the page's own intro (not shown)
  const parts = text.split(/^## +/m).slice(1)
  for (const part of parts) {
    const nl = part.indexOf('\n')
    const question = part.slice(0, nl < 0 ? undefined : nl).trim()
    const rest = nl < 0 ? '' : part.slice(nl + 1).trim()
    const html = (marked.parse(rest, { async: false }) as string).trim()
    const first = html.match(/<p>([\s\S]*?)<\/p>/)
    questions.push({
      slug: headingSlug(question),
      question,
      answer: first ? plain(first[1]!) : '',
      html,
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

/** Topics with only the questions matching every word of `q` (two letters or more); topics with none are left out */
export function searchHelp(topics: HelpTopic[], q: string): HelpTopic[] {
  const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1).slice(0, 8)
  if (!words.length) return topics
  return topics
    .map(t => ({ ...t, questions: t.questions.filter(x => words.every(w => x.text.includes(w))) }))
    .filter(t => t.questions.length)
}
