/**
 * Guest help (#334, D183): the manual's guest pages become /help, one page
 * per question, answer first. Read from the real docs/manual files.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fillHelpFacts, findQuestion, guestHelp, helpTopic, searchHelp } from '../../../layers/manual/server/lib/guestHelp'
import { readersTag } from '../../../layers/manual/server/lib/manualDoc'
import { parseReleases } from '../../../layers/manual/server/lib/releases'

const dir = join(__dirname, '../../../docs/manual')
const files = readdirSync(dir).filter(f => f.endsWith('.md')).map(file => ({ file, md: readFileSync(join(dir, file), 'utf8') }))
const topics = guestHelp(files)
const questions = topics.flatMap(t => t.questions)
const presets = JSON.parse(readFileSync(join(__dirname, '../../../seeds/policy-presets.json'), 'utf8')).presets as Array<{ depositPercent: number }>

describe('guest help topics (#334)', () => {
  it('has the four topics the issue names, in order, each with questions', () => {
    expect(topics.map(t => t.slug)).toEqual(['cancelling', 'paying', 'getting-there', 'what-to-bring'])
    for (const t of topics) {
      expect(t.blurb, t.slug).not.toBe('')
      expect(t.questions.length, t.slug).toBeGreaterThanOrEqual(3)
    }
  })

  it('serves only pages written for guests', () => {
    const guestFiles = files.filter(f => /^audience:\s*\[[^\]]*\bguest\b/m.test(f.md)).map(f => f.file)
    expect(guestFiles.length).toBe(4)
    expect(topics.length).toBe(guestFiles.length)
    expect(guestHelp(files.filter(f => !guestFiles.includes(f.file)))).toEqual([])
  })

  it('every question has its own address, and answers first in a sentence or two', () => {
    const slugs = questions.map(q => q.slug)
    expect(slugs.filter((s, i) => slugs.indexOf(s) !== i)).toEqual([])
    for (const q of questions) {
      expect(q.slug, q.question).toMatch(/^[a-z0-9-]{3,120}$/)
      expect(q.question, q.slug).toMatch(/\?$/)
      expect(q.answer.length, q.slug).toBeGreaterThan(10)
      expect(q.answer.length, q.slug).toBeLessThanOrEqual(260)
      expect(q.html.startsWith('<p>'), q.slug).toBe(true)
    }
  })

  it('fills the facts that live in code, and none is left unfilled', () => {
    expect(questions.some(q => q.html.includes('{{'))).toBe(false)
    expect(findQuestion(topics, 'can-i-get-my-money-back-if-i-cancel')!.question.html).toContain('Cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days.')
    expect(fillHelpFacts('a {{no-such-fact}} b')).toBe('a {{no-such-fact}} b')
  })

  it('says only deposits the policy presets have, and not that any kind of trip is paid in full (presets differ by occasion)', () => {
    expect(topics.find(t => t.slug === 'paying')!.questions.map(q => q.text).join(' ')).not.toMatch(/day trips are paid in full/)
    const paying = topics.find(t => t.slug === 'paying')!.questions.map(q => q.text).join(' ')
    const said = [...paying.matchAll(/(\d+)%/g)].map(m => Number(m[1]))
    expect(said.length).toBeGreaterThan(0)
    for (const n of said) expect(presets.map(p => p.depositPercent)).toContain(n)
  })

  it('links only to our own pages that exist, or the web; raw HTML is text', () => {
    for (const q of questions) {
      for (const [, href] of q.html.matchAll(/href="([^"]+)"/g)) expect(href, q.slug).toMatch(/^(https:\/\/|\/near\/accra$|\/help|\/privacy$|\/$)/)
      expect(q.html, q.slug).not.toMatch(/<script|<iframe|<img/)
    }
    const t = helpTopic('99-help-x.md', '---\naudience: [guest]\n---\n## Is it safe?\n\nYes <script>x</script> [repo](../code/16.md) [ours](/near/accra) [web](https://example.com)\n')
    expect(t.questions[0]!.html).toContain('&lt;script&gt;')
    expect(t.questions[0]!.html).toContain('<span>repo</span>')
    expect(t.questions[0]!.html).toContain('<a href="/near/accra">ours</a>')
    expect(t.questions[0]!.html).toContain('target="_blank" rel="noopener"')
  })

  it('search keeps the questions with every word, across the answers too', () => {
    expect(searchHelp(topics, 'refund').flatMap(t => t.questions.map(q => q.slug))).toContain('can-i-get-my-money-back-if-i-cancel')
    expect(searchHelp(topics, 'Kotoka pick-up').flatMap(t => t.questions.map(q => q.slug))).toEqual(['im-landing-at-kotoka-can-someone-meet-me'])
    expect(searchHelp(topics, 'zebra crossing')).toEqual([])
    expect(searchHelp(topics, ' ')).toEqual(topics)
  })
})

describe('"everyone" still means people with an account (#334)', () => {
  it('a for: everyone section or release group never reaches guests', () => {
    expect(readersTag('## Steps <!-- for: everyone -->')).not.toContain('guest')
    const [r] = parseReleases('## Unreleased\n\n**For all** <!-- for: everyone -->\n\n- a line\n')
    expect(JSON.stringify(r)).not.toContain('guest')
  })
})

describe('guest help after the review (#334)', () => {
  it('a section tagged for other readers is never a guest question', () => {
    const t = helpTopic('99-help-x.md', '---\naudience: [guest]\n---\n## Can I? <!-- for: guest -->\n\nYes.\n\n## Refund steps <!-- for: sys-admin -->\n\nStaff only.\n\n## Everyone? <!-- for: everyone -->\n\nAccounts only.\n\n## Is it open?\n\nYes, it is.\n')
    expect(t.questions.map(q => q.question)).toEqual(['Can I?', 'Is it open?'])
    expect(JSON.stringify(t)).not.toContain('Staff only')
  })
  it('guest pages hold no code blocks (a `## ` in one would split a question)', () => {
    for (const f of files.filter(f => /^audience:\s*\[[^\]]*\bguest\b/m.test(f.md))) expect(f.md, f.file).not.toMatch(/^\s*(```|~~~)/m)
  })
  it('the FAQPage words keep punctuation and paragraphs apart', () => {
    const q = findQuestion(topics, 'where-is-senchi')!.question
    expect(q.words).toContain('see things by travel time.')
    expect(q.words).not.toMatch(/ [.,;:]/)
    expect(q.words).toMatch(/Friday evening\. For travel times/)
  })
})
