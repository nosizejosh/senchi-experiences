/**
 * The pull request guard (scripts/pr-guard.mjs) that the docs guard runs.
 * Each rule is shown failing on a bad description before passing a good one.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ES module without types
import { checkBase, checkDecisions, checkProof, checkPullRequest, checkTestPlanSections, isDocsOnly, section } from '../../../scripts/pr-guard.mjs'

const template = readFileSync(join(__dirname, '../../../.github/pull_request_template.md'), 'utf8')
const code = ['scripts/pr-guard.mjs', 'docs/decisions.md']

const filled = template
  .replace('- Commands run, with their result lines:', '- Commands run, with their result lines: `npm run lint`: 0 errors, 178 warnings; `npm run test:run`: 630 passed')
  .replace('- Red first:', '- Red first: with the check broken, 2 tests failed')
  .replace('- Screenshots:', '- Screenshots: no UI change')
  .replace('- Test plan on the production build:', '- Test plan on the production build: none')

describe('Proof in every pull request (D86, #327)', () => {
  it('reads the Proof section of the template', () => {
    expect(section(template, 'Proof')).toContain('Commands run')
  })

  it('fails a ready pull request whose Proof is still the placeholder', () => {
    const errors = checkProof({ body: template, files: code, draft: false })
    expect(errors).toHaveLength(4)
    expect(errors[0]).toMatch(/Commands run.*empty/)
  })

  it('fails a description with no Proof section, or an empty one', () => {
    expect(checkProof({ body: '## Summary\nA change', files: code, draft: false })[0]).toMatch(/no "## Proof"/)
    expect(checkProof({ body: '## Proof\n\n<!-- later -->\n', files: code, draft: false })[0]).toMatch(/Proof is empty/)
  })

  it('fails "tests pass" without result lines', () => {
    const body = filled.replace(/`npm run lint`.*630 passed/, 'tests pass, lint clean')
    expect(checkProof({ body, files: code, draft: false })).toEqual([expect.stringMatching(/no result lines/)])
  })

  it('fails one empty line among filled ones', () => {
    const body = filled.replace('- Screenshots: no UI change', '- Screenshots:')
    expect(checkProof({ body, files: code, draft: false })).toEqual([expect.stringMatching(/Screenshots" is empty/)])
  })

  it('passes a filled Proof', () => {
    expect(checkProof({ body: filled, files: code, draft: false })).toEqual([])
  })

  it('passes Proof written as free text with result lines', () => {
    expect(checkProof({ body: '## Proof\n`npm run test:run`: 630 passed\n', files: code, draft: false })).toEqual([])
  })

  it('skips drafts and docs-only pull requests', () => {
    expect(checkProof({ body: template, files: code, draft: true })).toEqual([])
    expect(checkProof({ body: template, files: ['docs/decisions.md', 'CLAUDE.md'], draft: false })).toEqual([])
  })

  it('counts a pull request as docs only when every file is under docs/ or Markdown', () => {
    expect(isDocsOnly(['docs/x.md', 'README.md'])).toBe(true)
    expect(isDocsOnly(['docs/x.md', 'scripts/x.mjs'])).toBe(false)
    expect(isDocsOnly([])).toBe(false)
  })
})

describe('rules into checks (D87, #328)', () => {
  const decisions = readFileSync(join(__dirname, '../../../docs/decisions.md'), 'utf8')
  const d = (n: number, title = 'A decision') => `## 2026-12-06 — D${n}: ${title}\n- **Decision:** x\n`

  it('the decision log has unique numbers in order', () => {
    expect(checkDecisions(decisions)).toEqual([])
  })

  it('fails a decision number used twice, as on 6 Dec (D65/D66, D68–D71)', () => {
    expect(checkDecisions(d(65) + d(66) + d(66, 'Another'))).toEqual([expect.stringMatching(/D66 is used twice/)])
  })

  it('fails a number out of order, and a heading without a number', () => {
    expect(checkDecisions(d(74) + d(75) + d(73))).toEqual([expect.stringMatching(/D73 comes after D75/)])
    expect(checkDecisions(d(1) + '## 2026-12-06 — A decision with no number\n')).toEqual([expect.stringMatching(/heading reads/)])
  })

  it('allows gaps, for numbers reserved by open pull requests', () => {
    expect(checkDecisions(d(72) + d(74) + d(86))).toEqual([])
  })

  it('sends features into develop; only release and hotfix branches into master', () => {
    expect(checkBase({ base: 'master', head: 'feature/328-rules-into-checks' })).toEqual([expect.stringMatching(/change the base to develop/)])
    expect(checkBase({ base: 'master', head: 'release/0.4.0' })).toEqual([])
    expect(checkBase({ base: 'master', head: 'hotfix/0.4.1' })).toEqual([])
    expect(checkBase({ base: 'develop', head: 'feature/328-rules-into-checks' })).toEqual([])
  })

  it('fails a ready pull request that leaves its Test plan sections as the placeholder', () => {
    expect(checkTestPlanSections({ body: template, files: code, draft: false })).toEqual([expect.stringMatching(/"Plan" is empty/)])
    expect(checkTestPlanSections({ body: '## Summary\nx', files: code, draft: false })).toEqual([expect.stringMatching(/no "## Test plan sections"/)])
  })

  it('fails a plan named with no sections', () => {
    const body = template.replace('- Plan:', '- Plan: Senchi test plan: guest booking')
    expect(checkTestPlanSections({ body, files: code, draft: false })).toEqual([expect.stringMatching(/no sections are listed/)])
  })

  it('passes "none", or a plan with its sections, and skips drafts and docs-only', () => {
    expect(checkTestPlanSections({ body: template.replace('- Plan:', '- Plan: none'), files: code, draft: false })).toEqual([])
    const named = template.replace('- Plan:', '- Plan: Senchi test plan: guest booking').replace('- New sections:', '- New sections: F')
    expect(checkTestPlanSections({ body: named, files: code, draft: false })).toEqual([])
    expect(checkTestPlanSections({ body: template, files: code, draft: true })).toEqual([])
    expect(checkTestPlanSections({ body: template, files: ['docs/x.md'], draft: false })).toEqual([])
  })

  it('runs every rule together', () => {
    const body = filled.replace('- Plan:', '- Plan: none')
    expect(checkPullRequest({ body, files: code, draft: false, base: 'develop', head: 'feature/x', decisions })).toEqual([])
    expect(checkPullRequest({ body, files: code, draft: true, base: 'master', head: 'feature/x', decisions: d(2) + d(1) })).toHaveLength(2)
  })
})
