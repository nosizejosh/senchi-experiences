/**
 * The pull request guard (scripts/pr-guard.mjs) that the docs guard runs.
 * Each rule is shown failing on a bad description before passing a good one.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ES module without types
import { checkProof, isDocsOnly, section } from '../../../scripts/pr-guard.mjs'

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
