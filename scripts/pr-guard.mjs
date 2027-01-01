#!/usr/bin/env node
/**
 * Pull request guard, run by the docs guard (.github/actions/guards).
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
 *   Test plans in the repository (D159, #484): a ready pull request names its
 *   plan by its file in docs/test-plans/ and changes that file, and never
 *   names a Claude Doc as its plan.
 *   One-way doors (D88, #329, docs/code/35-one-way-doors.md): a pull request
 *   that touches a door is labelled `one-way-door` for Josh's review, and when
 *   ready it names the door and where its proof is.
 *   Fresh review (D89, #330): a ready feature or one-way-door pull request
 *   reports its fresh review in Proof.
 *   What's new (D93, #357): a ready pull request that changes pages,
 *   components or server routes and names a test plan adds its own file to
 *   docs/unreleased/, or says "no person-facing change". Each file there is
 *   named and shaped as the app reads it, and a release leaves none (D379).
 *   Learnings (D487, #1290): each is a new file in docs/learnings/, never a
 *   section in docs/learnings.md or a row in another's file.
 *
 * In the workflow it reads PR_BODY, PR_DRAFT, BASE_REF, HEAD_REF, BASE_SHA and
 * HEAD_SHA, and docs/decisions.md and the learnings from the checkout. Locally:
 *
 *   node scripts/pr-guard.mjs --body-file body.md [--draft] [--files a,b] [--base-sha origin/develop]
 *     [--base develop] [--head feature/1-x]
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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
 * Indented lines under a label (sub-bullets) are part of its value (#491).
 * Returns { labels: { label: value }, other: text that isn't a label line }.
 */
export function fields (text, labels) {
  const found = {}
  const other = []
  let current = null
  for (const line of stripComments(text).split('\n')) {
    const m = line.match(/^\s*[-*]\s*([^:]+):(.*)$/)
    const label = m && labels.find(l => l.toLowerCase() === m[1].trim().toLowerCase())
    if (label) { found[label] = m[2].trim(); current = label }
    else if (current && /^\s+\S/.test(line)) found[current] = `${found[current]} ${line.trim()}`.trim()
    else {
      if (!/^\s*$/.test(line)) current = null
      if (line.trim()) other.push(line.trim())
    }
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
    if (labels[l]) continue
    // A line that starts like the label but isn't it: its value was never read
    const start = l.toLowerCase().split(/[\s,]+/).slice(0, 2).join(' ')
    const near = present.includes(l) ? null : other.split('\n').map(x => x.match(/^[-*]\s*([^:]+):/)?.[1].trim()).find(x => x?.toLowerCase().startsWith(start))
    errors.push(near
      ? `Proof: "${near}" isn't the template's label (D86). Write "${l}:".`
      : `Proof: "${l}" is empty (D86). Fill it in, or write "none" / "no UI change" where that is true.`)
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

/**
 * #479: a feature/<n>-… branch's pull request says "Closes #n" or "Part of #n",
 * so commits for another issue on the branch are noticed before review.
 */
export function checkBranchIssue ({ head, body, draft }) {
  const m = head?.match(/^feature\/(\d+)-/)
  if (draft || !m) return []
  const named = [...(body ?? '').matchAll(/\b(?:closes|part of|fixes|resolves)\s+#(\d+)/gi)].map(x => x[1])
  if (named.includes(m[1])) return []
  return [`The branch ${head} is for issue #${m[1]}, but the description doesn't say "Closes #${m[1]}" or "Part of #${m[1]}" (#479). Commits for another issue may have landed on this branch: check git branch --show-current before each commit, and move them.`]
}

export const PLAN_LABELS = ['Plan', 'New sections', 'Changed sections']

/** A test plan file: docs/test-plans/<area>.md (D156) */
export const TEST_PLAN_FILE = /^docs\/test-plans\/(?!README\.md$)[^/]+\.md$/

/**
 * D87: a ready pull request names its Test plan sections, or says "none"
 * (CLAUDE.md rule 12, D64). D159: the plan is a file in docs/test-plans/ that
 * the pull request changes, never a Claude Doc.
 */
export function checkTestPlanSections ({ body, files, draft }) {
  if (draft || isDocsOnly(files)) return []
  const text = section(body, 'Test plan sections')
  if (text == null) return ['The description has no "## Test plan sections" section (D64, D87). Use the pull request template.']
  const { labels } = fields(text, PLAN_LABELS)
  const plan = labels.Plan
  if (!plan) return ['Test plan sections: "Plan" is empty (D87). Name the plan and its sections, or write "none".']
  if (/^none\b/i.test(plan)) return []
  if (/claude\.ai\/(code\/)?artifact/i.test(plan)) {
    return [`Test plan sections: ${plan} is a Claude Doc. Test plans live in docs/test-plans/<area>.md now (D156): add the tests there and name the file.`]
  }
  if (!labels['New sections'] && !labels['Changed sections']) {
    return [`Test plan sections: ${plan} is named but no sections are listed (D87). Fill in "New sections" or "Changed sections".`]
  }
  const named = [...new Set(plan.match(/docs\/test-plans\/[a-z0-9-]+\.md/g) ?? [])].filter(f => TEST_PLAN_FILE.test(f))
  if (!named.length) {
    return [`Test plan sections: name the plan by its file, docs/test-plans/<area>.md (D159); got "${plan}".`]
  }
  const unchanged = named.filter(f => !files.includes(f))
  if (unchanged.length) {
    return [`Test plan sections: ${unchanged.join(', ')} is named, but this pull request doesn't change it (D159). Add or change the tests there in this pull request.`]
  }
  return []
}

const DECISION = /^## (\d{4}-\d{2}-\d{2}) — D(\d+): \S/

/**
 * D87: every decision heading reads "## <date> — D<n>: <title>", numbers are
 * unique, and they rise down the file. A number reserved by a pull request
 * that merges late goes in its place by number, not at the bottom.
 */
export const FIRST_DECISION_FILE = 214

export function checkDecisions (text, files = {}) {
  const errors = []
  let last = 0
  const seen = new Map()
  String(text ?? '').split('\n').forEach((line, i) => {
    if (!line.startsWith('## ')) return
    const m = line.match(DECISION)
    if (!m) { errors.push(`docs/decisions.md line ${i + 1}: a decision heading reads "## <date> — D<n>: <title>" (D87): ${line.slice(0, 60)}`); return }
    const n = Number(m[2])
    if (n >= FIRST_DECISION_FILE) errors.push(`docs/decisions.md line ${i + 1}: D${n} is a new decision, so it goes in its own file docs/decisions/D${n}-<short-title>.md, which never conflicts with another pull request (#459, D214).`)
    if (seen.has(n)) errors.push(`docs/decisions.md line ${i + 1}: D${n} is used twice (also line ${seen.get(n)}). Take the next free number (D87).`)
    else if (n < last) errors.push(`docs/decisions.md line ${i + 1}: D${n} comes after D${last}. Move it up to its place by number (D87).`)
    seen.set(n, i + 1)
    last = Math.max(last, n)
  })
  // From D214 each decision is a file: docs/decisions/D<n>-<title>.md, its first line the usual heading (#459, D214)
  for (const [name, body] of Object.entries(files)) {
    const f = name.match(/^D(\d+)-[a-z0-9][a-z0-9-]*\.md$/)
    if (!f) { errors.push(`docs/decisions/${name}: name it D<n>-<short-title>.md, lower case with hyphens (D214).`); continue }
    const n = Number(f[1])
    const heading = String(body ?? '').split('\n')[0]
    const h = heading.match(DECISION)
    if (!h || Number(h[2]) !== n) errors.push(`docs/decisions/${name}: the first line reads "## <date> — D${n}: <title>" (D214).`)
    if (n < FIRST_DECISION_FILE) errors.push(`docs/decisions/${name}: decisions before D${FIRST_DECISION_FILE} stay in docs/decisions.md (D214).`)
    if (seen.has(n)) errors.push(`docs/decisions/${name}: D${n} is already used (docs/decisions.md line ${seen.get(n)}). Take the next free number (D87).`)
    const dup = Object.keys(files).filter(o => o !== name && o.startsWith(`D${n}-`))
    if (dup.length && name < dup[0]) errors.push(`docs/decisions/${name}: D${n} is used twice (also ${dup[0]}). Take the next free number (D87).`)
  }
  return errors
}

/**
 * D88: the doors that can't be closed again, and what opens each in a pull
 * request: a changed file's path, or an added line in a changed file. Keep in
 * step with docs/code/35-one-way-doors.md.
 */
export const DOORS = [
  {
    door: 'Money moving',
    paths: [/^layers\/payments\//, /^layers\/trails\/server\/utils\/huntTicket(Settle|Data)\.ts$/, /^layers\/trails\/server\/(utils\/sponsor(Data|Invoices)\.ts|api\/admin\/hunts\/sponsored\/\[id\]\/(paid|invoices))/, /^layers\/organisers\/server\/utils\/(organiserShare|organiserReward)\.ts$/, /^layers\/organisers\/shared\/utils\/organiserReward\.ts$/, /^layers\/field\/(server\/(utils\/scoutPay\w*\.ts|api\/admin\/scout-pay\/)|shared\/utils\/scoutPay\w*\.ts)/, /^layers\/booking\/server\/(utils\/(settleCharge|paymentJobs|refundPayment|refundSettle|startCheckout|payoutList|payoutAccess|hostStops|hostCharges|splitCheckout|payoutDetails|splitPayment|giftCards|giftCardLedger|codeSettings|referrals|weatherChanges|changesOwedBack|inStayOrders|inStayHost|cancelBooking|transferBack|moveBooking|moveOrders|partnerAnswers|transfers|corporate)\.ts|api\/bookings\/\[code\]\/(pay|gift-card|weather-change\/pay)|api\/host\/\[slug\]\/bookings\/\[code\]\/weather-changes\/\[id\]\/refund|api\/host\/\[slug\]\/payouts\/|api\/partner\/\[slug\]\/payout-details|api\/gift\/|api\/admin\/(gift-cards|affiliates|codes|offer-codes)\/)/, /^layers\/booking\/(server\/utils\/credit\.ts|shared\/utils\/credit\.ts|server\/api\/host\/\[slug\]\/(companies\/\[id\]\/credit|bookings\/\[code\]\/(credit|transfers|paybacks|cancel)|transfers\/))/, /^layers\/booking\/shared\/utils\/(codes|splitCheckout|partnerPayoutRules|hostPay|hostPayRules|move)\.ts$/, /^layers\/booking\/shared\/utils\/(settle|split|cancel|payouts|payments)\.ts$/, /^layers\/catalogue\/shared\/utils\/(pricing|cancellation)\.ts$/, /^layers\/themes\/server\/(utils\/hostBrand(Route)?\.ts|api\/host\/\[slug\]\/brand\/invoices\/)/, /^layers\/groups\/server\/api\/groups\/\[code\]\/(pay|split)\.post\.ts$/, /^layers\/booking\/server\/(utils\/splitSettings\.ts|api\/admin\/split-settings\/)/, /^layers\/catalogue\/(shared\/utils\/tax(Included)?\.ts|server\/utils\/taxSettings\.ts|server\/api\/admin\/taxes\/)/, /^layers\/booking\/server\/utils\/bookingTaxes\.ts$/, /^server\/(utils\/rule(Settings|Groups)\.ts|api\/admin\/rules\/)/, /^layers\/(shared\/shared\/utils\/ruleSettings|catalogue\/shared\/utils\/plannerRules|manual\/shared\/utils\/askHelp(Rules)?|booking\/shared\/utils\/(weatherRules|termsFeesRules|companyRules|refundNotice|weatherChange))\.ts$/, /^layers\/booking\/server\/(api\/(host\/\[slug\]\/in-stay\/items|in-stay\/\[code\]\/(items|orders\/\[id\])|admin\/host-payouts)\/|plugins\/payouts\.ts$|utils\/(chargeShares|moneyIn)\.ts$)/, /^layers\/field\/(server\/(utils\/tip(Rewards|Payouts|s)\.ts|api\/admin\/tips\/(\[id\]\/answer|spotters\/|payouts\/))|shared\/utils\/tip(Rules|s)\.ts$)/]
  },
  {
    door: 'Messages to real people',
    paths: [/^layers\/gates\/(server\/utils\/gateAsk|shared\/utils\/gateMessages)\.ts$/, /^server\/utils\/(drivers|outbox|sms|push|notify|whatsapp|messageLog|orgEmail|teamAlert|attentionPhones|codeCover|changeEmail)\.ts$/, /^layers\/messaging\/(server|shared)\//, /^layers\/tripdays\/(server|shared)\//, /^layers\/field\/server\/utils\/(tips|tipInbound|guideWaits|tipLate)\.ts$/, /^layers\/field\/server\/utils\/agreement(Sign|Office)\.ts$/, /^public\/push\/sw\.js$/, /^layers\/booking\/server\/utils\/(pushReminders|companyReminders|sendOnce)\.ts$/, /^layers\/booking\/shared\/utils\/(reminderRules|tryAgain)\.ts$/],
    lines: /resendInstance|emails\.send\(|emailAboutOrg\(|sendSms\(|sendPush\(|sendWhatsApp\(|sendTemplate\(|sendToPhone\(|coverBySms\(|sweepCovers\(|applyStatus\(|notifyGuest\(|alertTeam\(|sendChangeLink\(|afterEmailChanged\(|NUXT_ATTENTION_|arkesel|graph\.facebook\.com|api\.twilio\.com|NUXT_MESSAGES_|NUXT_SMS_|NUXT_WHATSAPP_|NUXT_PUSH_/i,
    within: /^(server|layers\/[^/]+\/(server|shared))\//
  },
  {
    door: 'Destructive database changes',
    paths: [],
    lines: /^\s*(DROP\s|TRUNCATE|DELETE\s+FROM|UPDATE\s+"?\w+"?\s+SET|ALTER\s+TABLE[^;]*\s(DROP|RENAME|ALTER\s+COLUMN[^;]*TYPE)\s)/i,
    within: /^supabase\/migrations\/.*\.sql$/
  },
  {
    door: 'Deleting guest or tenant data',
    paths: [/^layers\/gates\/server\/utils\/(guestGate|gatePhoto)\.ts$/, /^server\/api\/org\/delete/, /^server\/(utils\/removeApplicant\.ts|api\/admin\/organizations\/\[id\]\/remove-application)/, /^layers\/booking\/server\/(utils\/guestData\.ts|api\/admin\/guests\/)/, /^layers\/files\/server\/(utils\/(destroyFile|fieldPhoto)\.ts|api\/admin\/files\/)/, /^layers\/field\/server\/(utils\/(prospectClear|photoCopies)\.ts|api\/admin\/scouts\/prospects\/)/],
    lines: /\.delete\(\s*(booking|bookingLine|bookingPayer|payment|paymentRefund|interestSignup|theme|organization|member|partnership|product|partnerProfile|fieldProspect|partnerAgreement)\s*\)/,
    within: /^(server|layers\/[^/]+\/server)\//
  },
  {
    door: 'Publishing',
    paths: [/^\.github\/workflows\/release\.yml$/, /^layers\/catalogue\/(server\/api\/v1\/|(server|shared)\/utils\/(apiV1|v1Read)|server\/routes\/(sitemap|robots|llms))/, /^layers\/booking\/server\/(api\/v1\/|utils\/agentPath|routes\/mcp|mcp\/)/, /^docs\/releases\.md$/, /^layers\/themes\/server\/api\/admin\/themes\/\[slug\]\/publish/, /^layers\/trails\/server\/(utils\/trailData\.ts|api\/host\/)/, /^layers\/field\/(server\/(utils\/guide\.ts|api\/(admin\/)?guide\/)|shared\/utils\/guideFacts\.ts)/, /^layers\/field\/(server\/(utils\/agreement\w*\.ts|api\/(admin\/agreements|agreement)\/)|shared\/utils\/agreement\w*\.ts)/, /^layers\/catalogue\/(server|shared)\/utils\/paperCopy\w*\.ts$/, /^layers\/catalogue\/server\/api\/host\/\[slug\]\/partners\/\[id\]\/paper-copy/]
  },
  {
    door: "Guests' words to an AI provider",
    // Ask Help (#666, D269) sends staff questions and manual sections through the same adapters: what it sends is the same door
    paths: [/^layers\/concierge\/(server|shared)\//, /^layers\/manual\/server\/(utils\/askHelp|lib\/askHelpSections)/, /^layers\/manual\/shared\/utils\/askHelp\.ts$/, /^layers\/manual\/server\/api\/manual\/ask\./, /^layers\/booking\/(server\/utils\/reviewReplyDraft|shared\/utils\/reviewReplyDesk)\.ts$/]
  },
  {
    door: "Sharing guests' photos publicly",
    paths: [/^layers\/memories\/server\/utils\/(publishStory|destroyMemory|memoryRetention|memoryForget|memoryPartner)\.ts$/, /^layers\/memories\/server\/api\/partner\//, /^layers\/memories\/server\/api\/memories\/\[code\]\/(link|publish)/, /^layers\/memories\/server\/api\/admin\/(memories|content-queue)\//, /^layers\/memories\/(server\/(utils|lib)|shared\/utils)\/contentQueue/, /^layers\/memories\/server\/api\/memories\/\[code\]\/act\.post\.ts$/],
    lines: /\.(insert|delete)\(\s*(storyLink|memoryItem)\s*\)/,
    within: /^(server|layers\/[^/]+\/server)\//
  },
  {
    // What a rule may do with nobody asked (#1089, D449): the list of actions, their levels and who runs them
    door: 'The app acting by itself',
    paths: [/^layers\/rules\/server\/(playbooks|approvals|plugins\/(playbooks|approvals)|api\/admin\/(playbooks|approvals))/, /^layers\/catalogue\/server\/utils\/instantPause\.ts$/, /^layers\/rules\/server\/utils\/channelCost\.ts$/, /^layers\/rules\/server\/utils\/channelCostMeta\.ts$/]
  },
  {
    door: 'Auth, permissions and RLS',
    // A desk's token, and all it opens (#1092, D498)
    paths: [/^layers\/gates\/server\/utils\/(guestGate|gateAsk|gatePhoto)\.ts$/, /^layers\/ops\/(server|shared)\//, /^server\/utils\/(auth|changeEmail|permissions|requirePermission|isSystemAdmin|orgHelpers|orgApplications|orgKinds|orgSlug|db-rls|tenantSignup)\.ts$/, /^server\/api\/admin\/organizations\/\[id\]\/(application|kinds)\.post\.ts$/, /^layers\/payments\/server\/utils\/requireSysAdmin\.ts$/, /^layers\/auth\/server\//, /^server\/middleware\//, /^layers\/[^/]+\/server\/middleware\//, /^layers\/files\/(server|shared)\/utils\/orgFiles\.ts$/, /^layers\/memories\/server\/utils\/(memoryData|memoryInvite)\.ts$/, /^layers\/memories\/server\/api\/(album-invites\/|memories\/\[code\]\/(key|invite)\.post\.ts$)/, /^server\/(api\/(auth|permissions)\/|api\/org\/invite\.post\.ts$|database\/schema\/auth\.ts$|plugins\/bootstrap\.ts$)/],
    lines: /CREATE\s+POLICY|DROP\s+POLICY|ROW\s+LEVEL\s+SECURITY|GRANT\s|REVOKE\s/i,
    within: /^supabase\/migrations\/.*\.sql$/
  },
  {
    door: 'Secrets and env',
    paths: [/^\.env\.example$/, /^server\/utils\/runtimeConfig\.ts$/, /^\.github\/workflows\/(migrate|branch-cleanup|backup)\.yml$/, /^scripts\/db-backup\.sh$/],
    lines: /\bsecrets\.|permissions:|NUXT_[A-Z_]*(SECRET|KEY|TOKEN|PASSWORD)/,
    within: /^\.github\/workflows\/|^nuxt\.config\.ts$/
  }
]

/** Which doors a pull request opens. `added` maps a file to its added lines */
export function doorsOpened (files, added = {}) {
  const hit = new Set()
  for (const d of DOORS) {
    for (const f of files) {
      if (d.paths.some(p => p.test(f))) hit.add(d.door)
      else if (d.lines && (!d.within || d.within.test(f)) && (added[f] ?? []).some(l => d.lines.test(l))) hit.add(d.door)
    }
  }
  return DOORS.map(d => d.door).filter(d => hit.has(d))
}

/** D88: a ready pull request that opens a door names it and where its proof is */
export function checkDoors ({ body, draft, doors }) {
  if (draft || !doors?.length) return []
  const text = section(body, 'One-way door')
  const value = text == null ? '' : stripComments(text).trim()
  if (!value || /^none\b/i.test(value)) {
    return [`This pull request opens a one-way door (${doors.join('; ')}). Under "## One-way door", say which and where its proof is, and wait for Josh's review (D88).`]
  }
  return []
}

/** A ticked "Feature" box in the Type section */
export const isFeature = body => /^\s*[-*]\s*\[x\]\s*Feature\b/im.test(section(body, 'Type') ?? '')

/** D89: a ready feature or one-way-door pull request says what its fresh review found and what was done */
export function checkFreshReview ({ body, files, draft, doors, labels }) {
  // A pull request Josh or the guard labelled one-way-door is reviewed too, whatever the files say (#478)
  const labelled = labels?.includes('one-way-door')
  if (draft || isDocsOnly(files) || !(isFeature(body) || doors?.length || labelled)) return []
  const text = section(body, 'Proof')
  if (text == null) return []
  const review = fields(text, ['Fresh review']).labels['Fresh review']
  if (!review || /^(none|n\/a|skipped|chore)\b/i.test(review)) {
    return [`Proof: "Fresh review" is ${review ? `"${review}"` : 'missing'} (D89). A ${doors?.length || labelled ? 'one-way-door' : 'feature'} pull request is reviewed by an agent that didn't build it (.claude/skills/fresh-review): say what it found and what you did.`]
  }
  return []
}

/** Pages, components, layouts and server routes: what a person can see or do (tests and docs are never these) */
export const PERSON_FACING = /^(app|layers\/[^/]+\/app)\/(pages|components|layouts)\/.+\.vue$|^(server|layers\/[^/]+\/server)\/(api|routes)\//

/** One pull request's What's new: docs/unreleased/<issue>-<short-title>.md (D379) */
export const UNRELEASED_FILE = /^docs\/unreleased\/\d+-[a-z0-9][a-z0-9-]*\.md$/

/**
 * D93, #357: a ready pull request that changes pages, components or server
 * routes and names a test plan (testers have something to try) adds its file
 * to docs/unreleased/ too, so What's new tells them. A chore says "no
 * person-facing change" in the template's What's new line. A line in
 * docs/unreleased.md still counts until the next release takes that file away
 * (D379): pull requests were open when the folder came.
 */
export function checkUnreleased ({ body, files, draft }) {
  if (draft || isDocsOnly(files)) return []
  const changed = files.filter(f => PERSON_FACING.test(f))
  if (!changed.length || files.some(f => f === 'docs/unreleased.md' || UNRELEASED_FILE.test(f))) return []
  const text = section(body, 'Test plan sections')
  if (text == null) return []
  const { labels, other } = fields(text, [...PLAN_LABELS, "What's new"])
  if (!labels.Plan || /^none\b/i.test(labels.Plan)) return []
  if (/no person-facing change/i.test(`${labels["What's new"] ?? ''} ${other}`)) return []
  return [`This pull request changes ${changed[0]}${changed.length > 1 ? ` and ${changed.length - 1} more` : ''} and names a test plan, but adds nothing to docs/unreleased/ (D93, D379). Add docs/unreleased/<issue>-<short-title>.md, with the plan under Retest (docs/unreleased/README.md); or, if no person can tell, write "no person-facing change" in the What's new line of Test plan sections.`]
}

const READERS = ['everyone', 'tester', 'host', 'partner', 'sys-admin']

/**
 * D379: the files in docs/unreleased/ are named and written as the app reads
 * them, checked here because a docs-only pull request skips the unit tests.
 * A release folds them all into docs/releases.md (scripts/fold-unreleased.mjs).
 */
export function checkUnreleasedFiles ({ unreleased = {}, base, head }) {
  const names = Object.keys(unreleased)
  if (base === 'master' && /^release\//.test(head ?? '')) {
    return names.length ? [`This release leaves ${names.length} in docs/unreleased/ (${names[0]}${names.length > 1 ? ', …' : ''}). Run node scripts/fold-unreleased.mjs "<version> — <date> — <title>" on the release branch (D379).`] : []
  }
  const errors = []
  for (const name of names) {
    const file = `docs/unreleased/${name}`
    if (!UNRELEASED_FILE.test(file)) { errors.push(`${file}: name it <issue>-<short-title>.md, lower case with hyphens (D379).`); continue }
    const lines = String(unreleased[name]).replace(/\r\n?/g, '\n').split('\n')
    const first = lines.find(l => l.trim()) ?? ''
    if (!/^\*\*.+?\*\*\s*(<!--.*-->)?\s*$/.test(first)) errors.push(`${file}: start with a group, a bold label on a line of its own, or the app shows nothing of what is above it (docs/unreleased/README.md).`)
    else if (/^\*\*Retest\*\*/i.test(first)) errors.push(`${file}: say what changed first; Retest comes after it.`)
    if (lines.some(l => /^#{1,6}\s/.test(l))) errors.push(`${file}: no headings; a heading would end the section it is folded into.`)
    for (const l of lines) {
      const tag = l.match(/^\*\*.+?\*\*\s*<!--(.*?)-->/)?.[1]
      const who = tag?.match(/^\s*for:\s*(.+?)\s*$/)?.[1].split(',').map(s => s.trim())
      if (tag != null && !who?.every(a => READERS.includes(a))) errors.push(`${file}: "<!--${tag}-->" names no reader the app knows. Write <!-- for: tester, host, partner -->, or everyone.`)
    }
  }
  return errors
}

/** D487: the only sections docs/learnings.md keeps; every other learning is a file of its own */
export const FRONT_HEADINGS = ['Habits that would have saved most of the time', 'How to reproduce a production problem locally']

/** The `## ` headings and where they are; a `##` comment inside a code block is not one */
export function headings (lines) {
  const found = []
  let fenced = false
  lines.forEach((l, line) => {
    if (l.startsWith('```')) fenced = !fenced
    else if (!fenced && l.startsWith('## ')) found.push({ line, title: l.slice(3).trim() })
  })
  return found
}

const LEARNING_FILE = /^(\d{4}-\d{2}-\d{2})-[a-z0-9][a-z0-9-]*\.md$/

/**
 * D487, #1290: a new learning lands in a file of its own, so it touches no
 * other pull request's lines. An entry already there can be put right (a row
 * for a row, a note under it); one that gains a row has taken a new learning.
 * `newFiles` are the files this pull request adds, `added` and `removed` the
 * lines it changes in each.
 */
export function checkLearnings ({ learnings, learningFiles = {}, newFiles = [], added = {}, removed = {} }) {
  const errors = []
  const how = 'Write it as its own file, docs/learnings/<date>-<short-title>.md (D487).'
  const front = String(learnings ?? '').replace(/\r\n/g, '\n').split('\n')
  for (const h of headings(front)) {
    if (!FRONT_HEADINGS.includes(h.title)) errors.push(`docs/learnings.md: "${h.title}" doesn't belong on the front page. ${how}`)
  }
  if (front.some(l => l.startsWith('|'))) errors.push(`docs/learnings.md: a table row doesn't belong on the front page. ${how}`)
  for (const [name, body] of Object.entries(learningFiles)) {
    const path = `docs/learnings/${name}`
    const date = LEARNING_FILE.exec(name)?.[1]
    if (!date) { errors.push(`${path}: name it <yyyy-mm-dd>-<short-title>.md, lower case with hyphens (D487).`); continue }
    const lines = String(body).replace(/\r\n/g, '\n').split('\n')
    const found = headings(lines)
    if (found.length !== 1 || found[0].line !== 0 || !found[0].title.startsWith(`${date} — `)) {
      errors.push(`${path}: it holds one entry, and its first line reads "## ${date} — <title>" (D487).`)
      continue
    }
    const rows = of => (of[path] ?? []).filter(l => l.startsWith('|')).length
    if (!newFiles.includes(path) && rows(added) > rows(removed)) errors.push(`${path} gains a table row: a new learning is a new file, so it never clashes with another's. ${how}`)
  }
  return errors
}

/**
 * Dependabot's own pull requests (D109): GitHub's account, not a branch name
 * anyone could choose. Their descriptions aren't ours, so Proof, Test plan
 * sections and the fresh review are skipped. CI is their proof, so the merge gate
 * asks for the label `tip` (D522); a one-way door they touch is still labelled and must be named.
 */
export const isDependabot = pr => pr.author === 'dependabot[bot]' && /^dependabot\//.test(pr.head ?? '')

export function checkPullRequest (pr) {
  const body = isDependabot(pr)
    ? [...checkDoors(pr)]
    : [...checkTestPlanSections(pr), ...checkProof(pr), ...checkUnreleased(pr), ...checkDoors(pr), ...checkFreshReview(pr), ...checkBranchIssue(pr)]
  return [
    ...checkBase(pr),
    ...body,
    ...(pr.decisions == null ? [] : checkDecisions(pr.decisions, pr.decisionFiles)),
    ...checkUnreleasedFiles(pr),
    ...(pr.learnings == null ? [] : checkLearnings(pr))
  ]
}

function changedFiles (baseSha, headSha) {
  const out = execFileSync('git', ['diff', '--name-only', `${baseSha}...${headSha}`], { encoding: 'utf8' })
  return out.split('\n').filter(Boolean)
}

/** Added and removed lines per file, from the diff */
function changedLines (baseSha, headSha) {
  const out = execFileSync('git', ['diff', '--unified=0', '--no-color', `${baseSha}...${headSha}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const added = {}
  const removed = {}
  let file = null
  let header = false
  for (const line of out.split('\n')) {
    // A file's header runs from "diff --git" to its first hunk; only lines after "@@" are content
    if (line.startsWith('diff --git ')) { file = null; header = true }
    else if (header && line.startsWith('+++ ')) file = line.startsWith('+++ b/') ? line.slice(6) : null
    else if (line.startsWith('@@')) header = false
    else if (!header && file && line.startsWith('+')) (added[file] ??= []).push(line.slice(1))
    else if (!header && file && line.startsWith('-')) (removed[file] ??= []).push(line.slice(1))
  }
  return { added, removed }
}

function main (argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const body = arg('--body-file') ? readFileSync(arg('--body-file'), 'utf8') : (process.env.PR_BODY ?? '')
  const draft = argv.includes('--draft') || process.env.PR_DRAFT === 'true'
  const baseSha = arg('--base-sha') ?? process.env.BASE_SHA
  const headSha = arg('--head-sha') ?? process.env.HEAD_SHA ?? 'HEAD'
  const files = arg('--files') ? arg('--files').split(',').filter(Boolean) : changedFiles(baseSha, headSha)
  const { added, removed } = arg('--files') ? { added: {}, removed: {} } : changedLines(baseSha, headSha)
  const newFiles = arg('--files') ? [] : execFileSync('git', ['diff', '--name-only', '--diff-filter=A', `${baseSha}...${headSha}`], { encoding: 'utf8' }).split('\n').filter(Boolean)
  const doors = doorsOpened(files, added)
  const decisions = existsSync('docs/decisions.md') ? readFileSync('docs/decisions.md', 'utf8') : null
  const decisionFiles = {}
  if (existsSync('docs/decisions')) for (const f of readdirSync('docs/decisions')) if (f !== 'README.md') decisionFiles[f] = readFileSync(join('docs/decisions', f), 'utf8')
  const unreleased = {}
  if (existsSync('docs/unreleased')) for (const f of readdirSync('docs/unreleased')) if (f !== 'README.md') unreleased[f] = readFileSync(join('docs/unreleased', f), 'utf8')
  const learnings = existsSync('docs/learnings.md') ? readFileSync('docs/learnings.md', 'utf8') : null
  const learningFiles = {}
  if (existsSync('docs/learnings')) for (const f of readdirSync('docs/learnings')) learningFiles[f] = readFileSync(join('docs/learnings', f), 'utf8')
  const base = arg('--base') ?? process.env.BASE_REF
  const head = arg('--head') ?? process.env.HEAD_REF
  const author = arg('--author') ?? process.env.PR_AUTHOR
  let labels = []
  try { labels = JSON.parse(process.env.PR_LABELS ?? '[]') } catch { /* no labels */ }
  const errors = checkPullRequest({ body, files, draft, base, head, author, decisions, decisionFiles, unreleased, doors, labels, learnings, learningFiles, newFiles, added, removed })
  console.log(`Pull request guard: ${files.length} files, ${draft ? 'draft' : 'ready'}${isDocsOnly(files) ? ', docs only' : ''}`)
  console.log(doors.length ? `One-way doors: ${doors.join('; ')}` : 'One-way doors: none')
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `one_way_door=${doors.length ? 'true' : 'false'}\n`)
  for (const e of errors) console.log(`::error::${e}`)
  if (errors.length) process.exit(1)
  console.log('Pull request guard passed.')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2))
