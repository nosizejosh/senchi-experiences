#!/usr/bin/env node
/**
 * Pull request guard, run by the docs guard (.github/workflows/docs-guard.yml).
 * No dependencies, so the workflow needs no `npm ci`. The rules are plain
 * functions so tests/unit/platform/pr-guard.test.ts can prove each one fails.
 *
 *   Proof (D86, #327): a ready pull request that changes more than docs pastes
 *   the commands it ran with their result lines, red-first evidence, screenshots
 *   and the test-plan run. Empty, the template's placeholder, or "tests pass"
 *   alone fails.
 *   Rules into checks (D87, #328): the base is `develop` (only release/* and
 *   hotfix/* go into `master`); a ready pull request names its Test plan
 *   sections; decision numbers in docs/decisions.md are unique and in order.
 *
 * In the workflow it reads PR_BODY, PR_DRAFT, BASE_REF, HEAD_REF, BASE_SHA and
 * HEAD_SHA, and docs/decisions.md from the checkout. Locally:
 *
 *   node scripts/pr-guard.mjs --body-file body.md [--draft] [--files a,b] [--base-sha origin/develop]
 *     [--base develop] [--head feature/1-x]
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** The text under `## <heading>` up to the next `## `, or null when the heading is missing */
export function section (body, heading) {
  const lines = String(body ?? '').replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex(l => l.trim().toLowerCase() === `## ${heading}`.toLowerCase())
  if (start < 0) return null
  const end = lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n')
}

export const stripComments = s => String(s ?? '').replace(/<!--[\s\S]*?(-->|$)/g, '')

/**
 * The template's "- Label: value" lines in a section, comments removed.
 * Returns { labels: { label: value }, other: text that isn't a label line }.
 */
export function fields (text, labels) {
  const found = {}
  const other = []
  for (const line of stripComments(text).split('\n')) {
    const m = line.match(/^\s*[-*]\s*([^:]+):(.*)$/)
    const label = m && labels.find(l => l.toLowerCase() === m[1].trim().toLowerCase())
    if (label) found[label] = m[2].trim()
    else if (line.trim()) other.push(line.trim())
  }
  return { labels: found, other: other.join('\n') }
}

/** Only files under docs/ or Markdown: such pull requests skip CI and the smoke test (D68), and need no Proof */
export const isDocsOnly = files => files.length > 0 && files.every(f => f.startsWith('docs/') || f.endsWith('.md'))

export const PROOF_LABELS = ['Commands run, with their result lines', 'Red first', 'Screenshots', 'Test plan on the production build']

/** D86: errors for the Proof section of a ready pull request */
export function checkProof ({ body, files, draft }) {
  if (draft || isDocsOnly(files)) return []
  const text = section(body, 'Proof')
  if (text == null) return ['The description has no "## Proof" section (D86). Use the pull request template.']
  const { labels, other } = fields(text, PROOF_LABELS)
  const present = Object.keys(labels)
  if (!present.length) {
    return other ? [] : ['Proof is empty (D86): paste the commands you ran and their result lines.']
  }
  const errors = []
  for (const l of PROOF_LABELS) {
    if (!labels[l]) errors.push(`Proof: "${l}" is empty (D86). Fill it in, or write "none" / "no UI change" where that is true.`)
  }
  const commands = labels[PROOF_LABELS[0]]
  if (commands && !/\d/.test(commands)) {
    errors.push('Proof: "Commands run" has no result lines (D86). "Tests pass" is not proof: paste counts such as "0 errors, 178 warnings" or "640 passed".')
  }
  return errors
}

/** D87: only release and hotfix branches go into master; everything else into develop (D28) */
export function checkBase ({ base, head }) {
  if (!base || !head) return []
  if (base === 'master' && !/^(release|hotfix)\//.test(head)) {
    return [`This pull request goes into master from ${head}. Only release/* and hotfix/* go into master; change the base to develop (D28, D87).`]
  }
  return []
}

export const PLAN_LABELS = ['Plan', 'New sections', 'Changed sections']

/** D87: a ready pull request names its Test plan sections, or says "none" (CLAUDE.md rule 12, D64) */
export function checkTestPlanSections ({ body, files, draft }) {
  if (draft || isDocsOnly(files)) return []
  const text = section(body, 'Test plan sections')
  if (text == null) return ['The description has no "## Test plan sections" section (D64, D87). Use the pull request template.']
  const { labels } = fields(text, PLAN_LABELS)
  const plan = labels.Plan
  if (!plan) return ['Test plan sections: "Plan" is empty (D87). Name the plan and its sections, or write "none".']
  if (!/^none\b/i.test(plan) && !labels['New sections'] && !labels['Changed sections']) {
    return [`Test plan sections: ${plan} is named but no sections are listed (D87). Fill in "New sections" or "Changed sections".`]
  }
  return []
}

const DECISION = /^## (\d{4}-\d{2}-\d{2}) — D(\d+): \S/

/**
 * D87: every decision heading reads "## <date> — D<n>: <title>", numbers are
 * unique, and they rise down the file. A number reserved by a pull request
 * that merges late goes in its place by number, not at the bottom.
 */
export function checkDecisions (text) {
  const errors = []
  let last = 0
  const seen = new Map()
  String(text ?? '').split('\n').forEach((line, i) => {
    if (!line.startsWith('## ')) return
    const m = line.match(DECISION)
    if (!m) { errors.push(`docs/decisions.md line ${i + 1}: a decision heading reads "## <date> — D<n>: <title>" (D87): ${line.slice(0, 60)}`); return }
    const n = Number(m[2])
    if (seen.has(n)) errors.push(`docs/decisions.md line ${i + 1}: D${n} is used twice (also line ${seen.get(n)}). Take the next free number (D87).`)
    else if (n < last) errors.push(`docs/decisions.md line ${i + 1}: D${n} comes after D${last}. Move it up to its place by number (D87).`)
    seen.set(n, i + 1)
    last = Math.max(last, n)
  })
  return errors
}

export function checkPullRequest (pr) {
  return [
    ...checkBase(pr),
    ...checkTestPlanSections(pr),
    ...checkProof(pr),
    ...(pr.decisions == null ? [] : checkDecisions(pr.decisions))
  ]
}

function changedFiles (baseSha, headSha) {
  const out = execFileSync('git', ['diff', '--name-only', `${baseSha}...${headSha}`], { encoding: 'utf8' })
  return out.split('\n').filter(Boolean)
}

function main (argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const body = arg('--body-file') ? readFileSync(arg('--body-file'), 'utf8') : (process.env.PR_BODY ?? '')
  const draft = argv.includes('--draft') || process.env.PR_DRAFT === 'true'
  const files = arg('--files')
    ? arg('--files').split(',').filter(Boolean)
    : changedFiles(arg('--base-sha') ?? process.env.BASE_SHA, arg('--head-sha') ?? process.env.HEAD_SHA ?? 'HEAD')
  const decisions = existsSync('docs/decisions.md') ? readFileSync('docs/decisions.md', 'utf8') : null
  const base = arg('--base') ?? process.env.BASE_REF
  const head = arg('--head') ?? process.env.HEAD_REF
  const errors = checkPullRequest({ body, files, draft, base, head, decisions })
  console.log(`Pull request guard: ${files.length} files, ${draft ? 'draft' : 'ready'}${isDocsOnly(files) ? ', docs only' : ''}`)
  for (const e of errors) console.log(`::error::${e}`)
  if (errors.length) process.exit(1)
  console.log('Pull request guard passed.')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2))
