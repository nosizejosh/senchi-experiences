#!/usr/bin/env node
/**
 * llms-full.txt carries each product's Questions exactly as its page does
 * (#391, D96): for every product it lists, the questions and answers under
 * "#### Questions" match the page's FAQPage structured data, in order. Both
 * come from productFaqs(), but llms-full.txt loads the facts (schedule, own
 * terms, seller) its own way, so this catches the two drifting apart.
 *
 * Usage: node scripts/llms-check.mjs http://localhost:3000
 */
import { checker } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { check, failures } = checker()


try {
  const txt = await (await fetch(`${H}/llms-full.txt`)).text()
  // Each product's part ends at the next product or the next section (## Help, #334)
  const parts = txt.split('\n### ').slice(1).map(p => p.split('\n## ')[0]).filter(p => /\nPage: \S+\/experiences\//.test(p))
  check(parts.length >= 3, `llms-full.txt lists ${parts.length} products`)
  for (const part of parts) {
    const slug = part.match(/\nPage: \S+\/experiences\/([a-z0-9-]+)/)[1]
    const q = part.indexOf('#### Questions')
    const listed = q < 0 ? [] : [...part.slice(q).matchAll(/\*\*(.+?)\*\*\n(.+)/g)].map(m => [m[1], m[2]])
    const html = await (await fetch(`${H}/experiences/${slug}`)).text()
    const page = faqOf(html)
    const same = JSON.stringify(listed) === JSON.stringify(page)
    check(listed.length > 0 && same, `${slug}: ${listed.length} questions, the same as its page${same ? '' : ` (page has ${page.length}; first difference: ${JSON.stringify(listed.find((x, i) => JSON.stringify(x) !== JSON.stringify(page[i])))})`}`)
  }
  // Guest help (#334, D183): each answer is its page's, and its page answers that question first
  const help = txt.split('\n## Help\n')[1]?.split('\n## ')[0] ?? ''
  const answers = [...help.matchAll(/\*\*(.+?)\*\*\n(.+) \[More\]\((\S+)\)/g)]
  check(answers.length >= 10, `llms-full.txt has ${answers.length} help answers`)
  for (const [, q, a, link] of answers) {
    const html = await (await fetch(link.replace(/^https?:\/\/[^/]+/, H))).text()
    const [first] = faqOf(html)
    check(first?.[0] === q && first?.[1].startsWith(a), `help "${q}": its page answers it first, the same words (${first ? JSON.stringify(first[0]) : 'no FAQPage'})`)
  }
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}

function faqOf(html) {
  let page = []
  for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let d
    try { d = JSON.parse(m[1]) } catch { continue }
    for (const n of (Array.isArray(d) ? d : d['@graph'] ?? [d])) {
      if (n['@type'] === 'FAQPage') page = n.mainEntity.map(e => [e.name, e.acceptedAnswer.text])
    }
  }
  return page
}

if (failures.length) {
  console.error(`\n${failures.length} llms check(s) failed`)
  process.exit(1)
}
console.log('\nAll llms checks passed')
