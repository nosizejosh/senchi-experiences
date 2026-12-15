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

/** md() in geo.ts escapes Markdown; undo it to compare with the page's plain text */
const plain = s => s.replace(/\\([\\`*_[\]<>#|])/g, '$1')

try {
  const txt = await (await fetch(`${H}/llms-full.txt`)).text()
  const parts = txt.split('\n### ').slice(1).filter(p => /\nPage: \S+\/experiences\//.test(p))
  check(parts.length >= 3, `llms-full.txt lists ${parts.length} products`)
  for (const part of parts) {
    const slug = part.match(/\nPage: \S+\/experiences\/([a-z0-9-]+)/)[1]
    const q = part.indexOf('#### Questions')
    const listed = q < 0 ? [] : [...part.slice(q).matchAll(/\*\*(.+?)\*\*\n(.+)/g)].map(m => [plain(m[1]), plain(m[2])])
    const html = await (await fetch(`${H}/experiences/${slug}`)).text()
    let page = []
    for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
      let d
      try { d = JSON.parse(m[1]) } catch { continue }
      for (const n of (Array.isArray(d) ? d : d['@graph'] ?? [d])) {
        if (n['@type'] === 'FAQPage') page = n.mainEntity.map(e => [e.name, e.acceptedAnswer.text])
      }
    }
    const same = JSON.stringify(listed) === JSON.stringify(page)
    check(listed.length > 0 && same, `${slug}: ${listed.length} questions, the same as its page${same ? '' : ` (page has ${page.length}; first difference: ${JSON.stringify(listed.find((x, i) => JSON.stringify(x) !== JSON.stringify(page[i])))})`}`)
  }
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}

if (failures.length) {
  console.error(`\n${failures.length} llms check(s) failed`)
  process.exit(1)
}
console.log('\nAll llms checks passed')
