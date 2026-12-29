/**
 * The pull request guard (scripts/pr-guard.mjs) that the docs guard runs.
 * Each rule is shown failing on a bad description before passing a good one.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ES module without types
import { checkBase, checkBranchIssue, fields, checkDecisions, checkDoors, checkFreshReview, doorsOpened, isFeature, checkProof, checkPullRequest, checkTestPlanSections, checkUnreleased, checkUnreleasedFiles, DOORS, isDocsOnly, section } from '../../../scripts/pr-guard.mjs'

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

describe('one file per decision from D214 (#459)', () => {
  const file = (n: number, extra = '') => `## 2026-12-17 — D${n}: A title\n- **Decision:** x${extra}\n`
  const log = '## 2026-12-16 — D187: Old\n- **Decision:** x\n'

  it('passes well-formed decision files, including the real folder', () => {
    expect(checkDecisions(log, { 'D214-one-file.md': file(214), 'D215-next.md': file(215) })).toEqual([])
    const dir = join(__dirname, '../../../docs/decisions')
    const real = Object.fromEntries(readdirSync(dir).filter(f => f !== 'README.md').map(f => [f, readFileSync(join(dir, f), 'utf8')]))
    expect(Object.keys(real).length).toBeGreaterThan(0)
    expect(checkDecisions(readFileSync(join(__dirname, '../../../docs/decisions.md'), 'utf8'), real)).toEqual([])
  })

  it('fails a bad name, a heading that disagrees, a reused number and a new decision in decisions.md', () => {
    expect(checkDecisions(log, { 'decision-214.md': file(214) })).toEqual([expect.stringMatching(/name it D<n>-<short-title>\.md/)])
    expect(checkDecisions(log, { 'D214-x.md': file(215) })).toEqual([expect.stringMatching(/first line reads.*D214/)])
    expect(checkDecisions(log, { 'D214-a.md': file(214), 'D214-b.md': file(214) })).toEqual([expect.stringMatching(/D214 is used twice/)])
    expect(checkDecisions(log + '## 2026-12-17 — D214: Late\n', {})).toEqual([expect.stringMatching(/goes in its own file docs\/decisions\/D214/)])
    expect(checkDecisions(log, { 'D190-x.md': file(190) })).toEqual([expect.stringMatching(/before D214 stay in docs\/decisions\.md/)])
    expect(checkDecisions(log + '## 2026-12-16 — D188: Old\n', { 'D188-x.md': file(188) }).join()).toMatch(/already used/)
  })
})

describe('a Proof label that isn\'t the template\'s (#1214)', () => {
  it('is quoted, with the label to write, not called empty', () => {
    const body = '## Proof\n- Commands run, with their result lines (production build): 640 passed\n- Red first: no new check\n- Screenshots: no UI change\n- Test plan on the production build: none\n'
    expect(checkProof({ body, files: ['server/a.ts'], draft: false })).toEqual(['Proof: "Commands run, with their result lines (production build)" isn\'t the template\'s label (D86). Write "Commands run, with their result lines:".'])
  })
})

describe('indented lines under a Proof label are its content (#491)', () => {
  it('reads sub-bullets as the field, and still sees an empty one', () => {
    const labels = ['Red first', 'Screenshots']
    const nested = fields('- Red first:\n  - npm run test:run: 3 failed\n  - reverted the fix\n- Screenshots: none\n', labels)
    expect(nested.labels['Red first']).toBe('- npm run test:run: 3 failed - reverted the fix')
    expect(nested.labels.Screenshots).toBe('none')
    expect(fields('- Red first:\n- Screenshots: none\n', labels).labels['Red first']).toBe('')
    expect(fields('- Red first:\n\nplain text\n  - not under a label\n', labels).labels['Red first']).toBe('')
  })
})

describe('the branch number matches the issue (#479)', () => {
  it('fails a ready feature branch whose description names another issue, or none', () => {
    expect(checkBranchIssue({ head: 'feature/469-x', body: 'Closes #389', draft: false })).toEqual([expect.stringMatching(/#469.*Closes #469/)])
    expect(checkBranchIssue({ head: 'feature/469-x', body: 'no link', draft: false })).toHaveLength(1)
  })
  it('passes Closes or Part of the same number, and skips drafts, other branches and Dependabot', () => {
    expect(checkBranchIssue({ head: 'feature/469-x', body: 'Closes #469', draft: false })).toEqual([])
    expect(checkBranchIssue({ head: 'feature/469-x', body: 'Part of #470, closes #469', draft: false })).toEqual([])
    expect(checkBranchIssue({ head: 'feature/469-x', body: '', draft: true })).toEqual([])
    expect(checkBranchIssue({ head: 'release/0.4.0', body: '', draft: false })).toEqual([])
    expect(checkBranchIssue({ head: 'feature/no-number', body: '', draft: false })).toEqual([])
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
    const body = template.replace('- Plan:', '- Plan: docs/test-plans/guest-booking.md')
    expect(checkTestPlanSections({ body, files: code, draft: false })).toEqual([expect.stringMatching(/no sections are listed/)])
  })

  it('passes "none", or a plan with its sections and its file changed, and skips drafts and docs-only', () => {
    expect(checkTestPlanSections({ body: template.replace('- Plan:', '- Plan: none'), files: code, draft: false })).toEqual([])
    const named = template.replace('- Plan:', '- Plan: docs/test-plans/guest-booking.md').replace('- New sections:', '- New sections: F')
    expect(checkTestPlanSections({ body: named, files: [...code, 'docs/test-plans/guest-booking.md'], draft: false })).toEqual([])
    expect(checkTestPlanSections({ body: template, files: code, draft: true })).toEqual([])
    expect(checkTestPlanSections({ body: template, files: ['docs/x.md'], draft: false })).toEqual([])
  })

  it('fails a plan named without its file changed, and a Claude Doc as the plan (D159, #484)', () => {
    const named = template.replace('- Plan:', '- Plan: docs/test-plans/guest-booking.md').replace('- New sections:', '- New sections: F')
    expect(checkTestPlanSections({ body: named, files: code, draft: false })).toEqual([expect.stringMatching(/guest-booking\.md is named, but this pull request doesn't change it \(D159\)/)])
    expect(checkTestPlanSections({ body: named, files: [...code, 'docs/test-plans/payouts.md'], draft: false })).toHaveLength(1)
    const byName = named.replace('docs/test-plans/guest-booking.md', 'Senchi test plan: guest booking')
    expect(checkTestPlanSections({ body: byName, files: [...code, 'docs/test-plans/guest-booking.md'], draft: false })).toEqual([expect.stringMatching(/name the plan by its file/)])
    const doc = named.replace('docs/test-plans/guest-booking.md', '[Senchi test plan: guest booking](https://claude.ai/artifact/8u27MXdtmsRn3THDupqN4d)')
    expect(checkTestPlanSections({ body: doc, files: [...code, 'docs/test-plans/guest-booking.md'], draft: false })).toEqual([expect.stringMatching(/is a Claude Doc.*D156/)])
  })

  it('runs every rule together', () => {
    const body = filled.replace('- Plan:', '- Plan: none')
    expect(checkPullRequest({ body, files: code, draft: false, base: 'develop', head: 'feature/x', decisions })).toEqual([])
    expect(checkPullRequest({ body, files: code, draft: true, base: 'master', head: 'feature/x', decisions: d(2) + d(1) })).toHaveLength(2)
  })
})

describe('one-way doors (D88, #329)', () => {
  it('finds each door from the files a pull request changes', () => {
    expect(doorsOpened(['layers/payments/server/utils/paystack.ts'])).toEqual(['Money moving'])
    expect(doorsOpened(['layers/booking/server/utils/refundPayment.ts'])).toEqual(['Money moving'])
    // Moving a booking writes what a partner is paid (#835, D364) and refunds in-stay orders that can't move (#793, D366; #932)
    for (const f of ['layers/booking/server/utils/moveBooking.ts', 'layers/booking/server/utils/moveOrders.ts', 'layers/booking/shared/utils/move.ts']) expect(doorsOpened([f]), f).toEqual(['Money moving'])
    // What works out an amount, or whether something is paid or refunded (#896)
    for (const f of [...['settle', 'split', 'cancel', 'payouts', 'payments'].map(n => `booking/shared/utils/${n}`), ...['partnerAnswers', 'transfers', 'corporate'].map(n => `booking/server/utils/${n}`), 'catalogue/shared/utils/pricing', 'catalogue/shared/utils/cancellation']) expect(doorsOpened([`layers/${f}.ts`]), f).toEqual(['Money moving'])
    // Gift cards are money 82Brands holds (#62, D170)
    for (const f of ['layers/booking/server/utils/giftCards.ts', 'layers/booking/server/utils/giftCardLedger.ts', 'layers/booking/server/utils/referrals.ts', 'layers/booking/server/utils/codeSettings.ts', 'layers/booking/server/api/bookings/[code]/gift-card.post.ts', 'layers/booking/server/api/gift/index.post.ts', 'layers/booking/server/api/admin/gift-cards/[id]/action.post.ts', 'layers/booking/server/api/admin/affiliates/[id]/paid.post.ts', 'layers/booking/shared/utils/codes.ts']) {
      expect(doorsOpened([f])).toEqual(['Money moving'])
    }
    // Which refund a notice settles (D341), and whether a changed booking is paid (#848)
    for (const f of ['refundNotice', 'weatherChange', 'weatherRules', 'termsFeesRules', 'companyRules']) expect(doorsOpened([`layers/booking/shared/utils/${f}.ts`]), f).toEqual(['Money moving'])
    // Two that sat inside the booking layer's brackets and so matched nothing (#895)
    for (const f of ['layers/catalogue/shared/utils/plannerRules.ts', 'layers/manual/shared/utils/askHelpRules.ts']) expect(doorsOpened([f]), f).toEqual(['Money moving'])
    expect(doorsOpened(['layers/manual/shared/utils/askHelp.ts'])).toEqual(['Money moving', 'Guests\' words to an AI provider'])
    // The part of the taxes the planner reads, moved out of tax.ts (#1166)
    for (const f of ['tax', 'taxIncluded']) expect(doorsOpened([`layers/catalogue/shared/utils/${f}.ts`]), f).toEqual(['Money moving'])
    expect(doorsOpened(['server/utils/outbox.ts'])).toEqual(['Messages to real people'])
    expect(doorsOpened(['server/utils/sms.ts'])).toEqual(['Messages to real people'])
    // When a message to a partner or the team is sent again, though neither file sends one (D398, #1019)
    expect(doorsOpened(['layers/booking/server/utils/sendOnce.ts'])).toEqual(['Messages to real people'])
    expect(doorsOpened(['layers/booking/shared/utils/tryAgain.ts'])).toEqual(['Messages to real people'])
    // What the list left out: sign-in's own routes and in-stay money (#1177)
    for (const f of ['server/api/auth/[...all].ts', 'server/database/schema/auth.ts', 'server/plugins/bootstrap.ts', 'server/api/permissions/check.post.ts', 'server/api/org/invite.post.ts']) expect(doorsOpened([f]), f).toEqual(['Auth, permissions and RLS'])
    for (const f of ['layers/booking/server/api/host/[slug]/in-stay/items/[id]/refund.post.ts', 'layers/booking/server/api/host/[slug]/in-stay/items/[id]/cant.post.ts', 'layers/booking/server/api/in-stay/[code]/items/[id]/cancel.post.ts', 'layers/booking/server/api/in-stay/[code]/orders/[id]/pay.post.ts', 'layers/booking/server/api/admin/host-payouts/[slug]/write-off.post.ts', 'layers/booking/server/plugins/payouts.ts', 'layers/booking/server/utils/chargeShares.ts', 'layers/booking/server/utils/moneyIn.ts']) expect(doorsOpened([f]), f).toEqual(['Money moving'])
    expect(doorsOpened(['layers/booking/server/api/in-stay/[code]/menu.get.ts'])).toEqual([])
    const r = 'layers/booking/server/utils/receipts.ts'
    expect(doorsOpened([r], { [r]: ['    const r = await sendSms(phone, text, label)'] })).toEqual(['Messages to real people'])
    expect(doorsOpened(['server/api/org/delete.delete.ts'])).toEqual(['Deleting guest or tenant data'])
    expect(doorsOpened(['layers/files/server/api/admin/files/destroy.post.ts'])).toEqual(['Deleting guest or tenant data'])
    // A business a scout found, for good (#1139)
    expect(doorsOpened(['layers/field/server/utils/prospectClear.ts'])).toEqual(['Deleting guest or tenant data'])
    expect(doorsOpened(['server/utils/removeApplicant.ts'])).toEqual(['Deleting guest or tenant data'])
    expect(doorsOpened(['server/api/admin/organizations/[id]/remove-application.post.ts'])).toEqual(['Deleting guest or tenant data'])
    expect(doorsOpened(['layers/catalogue/server/api/v1/themes/index.get.ts', '.github/workflows/release.yml'])).toEqual(['Publishing'])
    expect(doorsOpened(['layers/catalogue/shared/utils/apiV1.ts'])).toEqual(['Publishing'])
    // The MCP server and the cores it shares with /api/v1 (#120, D152)
    for (const f of ['layers/booking/server/routes/mcp.ts', 'layers/booking/server/mcp/tools.ts', 'layers/booking/server/utils/agentPath.ts', 'layers/catalogue/server/utils/v1Read.ts', 'layers/booking/server/api/v1/quotes.post.ts']) expect(doorsOpened([f])).toEqual(['Publishing'])
    expect(doorsOpened(['server/utils/auth.ts', 'server/middleware/1.org-context.ts'])).toEqual(['Auth, permissions and RLS'])
    expect(doorsOpened(['layers/memories/server/utils/publishStory.ts'])).toEqual(["Sharing guests' photos publicly"])
    expect(doorsOpened(['layers/memories/server/utils/destroyMemory.ts'])).toEqual(["Sharing guests' photos publicly"])
    expect(doorsOpened(['layers/memories/server/api/memories/[code]/link.post.ts'])).toEqual(["Sharing guests' photos publicly"])
    const q = 'layers/memories/server/utils/albumItems.ts'
    expect(doorsOpened([q], { [q]: ['  await db.delete(memoryItem).where(eq(memoryItem.id, id))'] })).toEqual(["Sharing guests' photos publicly"])
    expect(doorsOpened([q], { [q]: ['  await db.select().from(memoryItem)'] })).toEqual([])
    expect(doorsOpened(['.env.example'])).toEqual(['Secrets and env'])
    // Production's backup reads its database and uploads a copy (D245): any change to it, with or without a secret
    expect(doorsOpened(['.github/workflows/backup.yml'])).toEqual(['Secrets and env'])
    expect(doorsOpened(['scripts/db-backup.sh'])).toEqual(['Secrets and env'])
  })

  it('every name in a door\'s paths still finds a file, so a misplaced bracket or a renamed file can\'t close a door unnoticed (#895)', () => {
    const tracked = execFileSync('git', ['ls-files'], { cwd: join(__dirname, '../../..'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).split('\n')
    // Listed ahead of the code: publishing a memory (#133) isn't built, and is a door the day it is
    const notBuilt = /publishStory|\(link\|publish\)/
    const dead: string[] = []
    for (const d of DOORS) {
      for (const p of d.paths) {
        const found = tracked.filter(f => p.test(f)).length
        for (const m of p.source.matchAll(/[A-Za-z][\w-]+/g)) {
          // With the name spoilt the pattern must find fewer files; if it doesn't, the name does nothing
          const without = new RegExp(`${p.source.slice(0, m.index)}~~${p.source.slice(m.index + m[0].length)}`)
          if (tracked.filter(f => without.test(f)).length === found && !(notBuilt.test(m[0]) || (!found && notBuilt.test(p.source)))) dead.push(`${d.door}: ${m[0]}`)
        }
      }
    }
    expect(dead).toEqual([])
  })

  it('finds doors from added lines: destructive SQL, policies, deletes, sends, secrets', () => {
    const m = 'supabase/migrations/0042_x.sql'
    expect(doorsOpened([m], { [m]: ['ALTER TABLE "product" ADD COLUMN "x" text;'] })).toEqual([])
    expect(doorsOpened([m], { [m]: ['DELETE FROM interest_signup WHERE created_at < now();'] })).toEqual(['Destructive database changes'])
    expect(doorsOpened([m], { [m]: ['CREATE POLICY "read" ON "booking" FOR SELECT USING (true);'] })).toEqual(['Auth, permissions and RLS'])
    const r = 'layers/catalogue/server/api/host/x.delete.ts'
    expect(doorsOpened([r], { [r]: ['  await db.delete(product).where(eq(product.id, id))'] })).toEqual(['Deleting guest or tenant data'])
    const e = 'layers/booking/server/utils/receipt.ts'
    expect(doorsOpened([e], { [e]: ['  await resendInstance.emails.send({ to })'] })).toEqual(['Messages to real people'])
    const w = '.github/workflows/smoke.yml'
    expect(doorsOpened([w], { [w]: ['  run: npm test'] })).toEqual([])
    expect(doorsOpened([w], { [w]: ['  DB: ${{ secrets.SUPABASE_DATABASE_URL }}'] })).toEqual(['Secrets and env'])
  })

  it('doesn\'t count docs or tests that only mention a sender', () => {
    const d = 'docs/code/35-one-way-doors.md'
    expect(doorsOpened([d], { [d]: ['Unless NUXT_MESSAGES_LIVE=true, resendInstance holds it'] })).toEqual([])
  })

  it('opens no door for copy, layout, docs or back-office UI', () => {
    expect(doorsOpened(['layers/themes/app/pages/[theme].vue', 'docs/manual/01-x.md', 'app/pages/admin/[tenant_slug]/index.vue', 'scripts/flow-check.mjs'])).toEqual([])
  })

  it('fails a ready door pull request that doesn\'t name its door; drafts and "none" for no door pass', () => {
    const doors = ['Money moving']
    expect(checkDoors({ body: template, files: code, draft: false, doors })).toEqual([expect.stringMatching(/opens a one-way door \(Money moving\)/)])
    expect(checkDoors({ body: template.replace(/(## One-way door\n\n<!--[\s\S]*?-->)/, '$1\nnone'), files: code, draft: false, doors })).toHaveLength(1)
    expect(checkDoors({ body: template.replace(/(## One-way door\n\n<!--[\s\S]*?-->)/, '$1\nMoney moving: refunds. Proof: payment-check.mjs, 40 ok'), files: code, draft: false, doors })).toEqual([])
    expect(checkDoors({ body: template, files: code, draft: true, doors })).toEqual([])
    expect(checkDoors({ body: template, files: code, draft: false, doors: [] })).toEqual([])
  })
})

describe('fresh review before ready (D89, #330)', () => {
  const feature = filled.replace('- [ ] Feature', '- [x] Feature')
  const reviewed = (body: string) => body.replace('- Fresh review:', '- Fresh review: 3 findings, 2 fixed, 1 answered below')

  it('reads the ticked Type box', () => {
    expect(isFeature(feature)).toBe(true)
    expect(isFeature(filled)).toBe(false)
  })

  it('fails a ready feature or one-way-door pull request without its fresh review', () => {
    expect(checkFreshReview({ body: feature, files: code, draft: false })).toEqual([expect.stringMatching(/"Fresh review" is missing.*feature/)])
    expect(checkFreshReview({ body: filled, files: code, draft: false, doors: ['Money moving'] })).toEqual([expect.stringMatching(/one-way-door/)])
    expect(checkFreshReview({ body: feature.replace('- Fresh review:', '- Fresh review: chore'), files: code, draft: false })).toHaveLength(1)
  })

  it('fails a ready pull request carrying the one-way-door label with a chore or empty review (#478)', () => {
    expect(checkFreshReview({ body: filled.replace('- Fresh review:', '- Fresh review: chore'), files: code, draft: false, doors: [], labels: ['one-way-door'] })).toEqual([expect.stringMatching(/one-way-door/)])
    expect(checkFreshReview({ body: filled, files: code, draft: false, doors: [], labels: ['one-way-door'] })).toHaveLength(1)
    expect(checkFreshReview({ body: reviewed(filled), files: code, draft: false, doors: [], labels: ['one-way-door'] })).toEqual([])
    expect(checkFreshReview({ body: filled, files: code, draft: false, doors: [], labels: ['chore'] })).toEqual([])
  })

  it('passes a reported review, and skips chores, drafts and docs-only', () => {
    expect(checkFreshReview({ body: reviewed(feature), files: code, draft: false })).toEqual([])
    expect(checkFreshReview({ body: filled, files: code, draft: false, doors: [] })).toEqual([])
    expect(checkFreshReview({ body: feature, files: code, draft: true })).toEqual([])
    expect(checkFreshReview({ body: feature, files: ['docs/x.md'], draft: false })).toEqual([])
  })
})

describe('What\'s new before ready (D93, #357)', () => {
  const planned = filled.replace('- Plan:', '- Plan: Senchi test plan: the planner (link)').replace('- Changed sections:', '- Changed sections: C (C4)')
  const page = ['layers/booking/app/pages/booking/[code].vue', 'tests/unit/booking/x.test.ts', 'docs/decisions.md']

  it('fails a ready pull request that changes a page and names a plan but adds nothing to docs/unreleased/', () => {
    expect(checkUnreleased({ body: planned, files: page, draft: false })).toEqual([expect.stringMatching(/booking\/\[code\]\.vue.*adds nothing to docs\/unreleased\//)])
    for (const f of ['app/components/BookSheet.vue', 'layers/themes/app/layouts/guest.vue', 'layers/booking/server/api/bookings/index.post.ts', 'server/routes/robots.txt.ts']) {
      expect(checkUnreleased({ body: planned, files: [f, 'docs/decisions.md'], draft: false }), f).toHaveLength(1)
    }
  })

  it('passes with a file of its own in docs/unreleased/ (D379), a line in the old file, or no person-facing change', () => {
    expect(checkUnreleased({ body: planned, files: [...page, 'docs/unreleased/711-change-your-email.md'], draft: false })).toEqual([])
    for (const f of ['docs/unreleased/README.md', 'docs/unreleased/notes.md']) expect(checkUnreleased({ body: planned, files: [...page, f], draft: false }), f).toHaveLength(1)
    expect(checkUnreleased({ body: planned, files: [...page, 'docs/unreleased.md'], draft: false })).toEqual([])
    expect(checkUnreleased({ body: planned.replace("- What's new:", "- What's new: no person-facing change"), files: page, draft: false })).toEqual([])
  })

  it('does not count the template\'s own hint as an answer', () => {
    expect(planned).toContain('no person-facing change')
    expect(checkUnreleased({ body: planned, files: page, draft: false })).toHaveLength(1)
  })

  it('skips plan "none", other files, drafts and docs-only', () => {
    expect(checkUnreleased({ body: filled.replace('- Plan:', '- Plan: none'), files: page, draft: false })).toEqual([])
    expect(checkUnreleased({ body: filled, files: page, draft: false })).toEqual([])
    expect(checkUnreleased({ body: planned, files: ['scripts/pr-guard.mjs', 'tests/unit/booking/x.test.ts', 'layers/booking/server/utils/quote.ts', 'docs/decisions.md'], draft: false })).toEqual([])
    expect(checkUnreleased({ body: planned, files: page, draft: true })).toEqual([])
    expect(checkUnreleased({ body: planned, files: ['docs/manual/21-guests.md'], draft: false })).toEqual([])
  })

  it('runs with the other rules', () => {
    const body = planned.replace('- Commands run, with their result lines:', '- Commands run, with their result lines: 3 passed').replace('- Red first:', '- Red first: no new check').replace('- Screenshots:', '- Screenshots: no UI change').replace('- Test plan on the production build:', '- Test plan on the production build: none')
    expect(checkPullRequest({ body, files: page, draft: false, base: 'develop', head: 'feature/1-x', doors: [] }).join('\n')).toMatch(/unreleased/)
  })
})

describe('the files in docs/unreleased/ (D379, #799)', () => {
  const good = '**Your profile** <!-- for: tester, host, partner -->\n- Something new (#711).\n\n**Platform**\n- A setting.\n'
  const one = (name: string, md = good) => checkUnreleasedFiles({ unreleased: { [name]: md }, base: 'develop', head: 'feature/711-x' })

  it('passes one written as the README says', () => {
    expect(one('711-change-your-email.md')).toEqual([])
    expect(checkUnreleasedFiles({ base: 'develop', head: 'feature/1-x' })).toEqual([])
  })

  it('fails a name, a start, a heading or a reader the app would not read', () => {
    for (const name of ['change-your-email.md', '711.md', '711-Change.md', '711-x.txt']) expect(one(name), name).toEqual([expect.stringMatching(/name it <issue>-<short-title>\.md/)])
    expect(one('711-x.md', '- Something new.\n')).toEqual([expect.stringMatching(/start with a group/)])
    expect(one('711-x.md', '')).toEqual([expect.stringMatching(/start with a group/)])
    expect(one('711-x.md', `${good}\n## 0.9.0\n`)).toEqual([expect.stringMatching(/no headings/)])
    expect(one('711-x.md', '**Retest** <!-- for: tester -->\n- x\n')).toEqual([expect.stringMatching(/say what changed first/)])
    for (const tag of ['for: hosts', 'for:', 'tester']) expect(one('711-x.md', `**A** <!-- ${tag} -->\n- B\n`), tag).toEqual([expect.stringMatching(/names no reader/)])
  })

  it('a release leaves none behind; a hotfix may, since they aren\'t on master', () => {
    const left = { unreleased: { '711-x.md': good }, base: 'master' }
    expect(checkUnreleasedFiles({ ...left, head: 'release/0.8.0' })).toEqual([expect.stringMatching(/leaves 1 in docs\/unreleased\/ \(711-x\.md\)/)])
    expect(checkUnreleasedFiles({ ...left, unreleased: {}, head: 'release/0.8.0' })).toEqual([])
    expect(checkUnreleasedFiles({ ...left, head: 'hotfix/0.7.1' })).toEqual([])
  })

  it('runs with the other rules', () => {
    expect(checkPullRequest({ body: '', files: ['docs/x.md'], draft: true, unreleased: { 'x.md': good } }).join()).toMatch(/docs\/unreleased\/x\.md/)
  })
})

describe('Dependabot pull requests (D109, #51)', () => {
  const pr = { body: 'Bumps the minor-and-patch group with 3 updates', files: ['package.json', 'package-lock.json'], draft: false, base: 'develop', author: 'dependabot[bot]', head: 'dependabot/npm_and_yarn/develop/minor-and-patch-1a2b' }

  it('skip the description rules, but not the base branch or the decision log', () => {
    expect(checkPullRequest(pr)).toEqual([])
    expect(checkPullRequest({ ...pr, base: 'master' })).toEqual([expect.stringMatching(/change the base to develop/)])
  })

  it('a person\'s branch named dependabot/… gets no exemption', () => {
    expect(checkPullRequest({ ...pr, author: 'nosizejosh' }).length).toBeGreaterThan(0)
    expect(checkPullRequest({ ...pr, author: undefined }).length).toBeGreaterThan(0)
  })

  it('a one-way door Dependabot touches must still be named', () => {
    expect(checkPullRequest({ ...pr, files: ['.github/workflows/migrate.yml'], doors: ['Secrets and env'] })).toEqual([expect.stringMatching(/opens a one-way door/)])
  })
})
