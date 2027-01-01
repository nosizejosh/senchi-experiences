import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { LABEL, RULES, TOOLS, buildIssue, codeFindings, dependencyFindings, doorsOf, install, known, missed, outside, ownLines, plain, readyLines, scannerEnv, secretFindings, sure, vueScript } from '../../../scripts/security-scan.mjs'

/**
 * The security scans (#1115, D27). What the scanners themselves find is proved
 * by `node scripts/security-scan.mjs --self-test`, which the weekly run starts
 * with; these hold what we do with it, and how the workflow may run.
 */
const root = join(__dirname, '../../..')
const workflows = join(root, '.github/workflows')
const read = (f: string) => readFileSync(join(workflows, f), 'utf8')
const files = readdirSync(workflows).filter(f => /\.ya?ml$/.test(f))

const finding = (over: Record<string, unknown> = {}) => ({ scan: 'code', id: `c-${'a'.repeat(16)}`, rule: 'ours-eval', path: 'app/x.ts', line: 3, places: 1, severity: 'high', confidence: 'high', words: 'Runs text as code.', ...over })
const report = (findings: unknown[], over = {}) => ({ commit: 'c'.repeat(40), scans: { secrets: { findings: [] }, code: { findings }, dependencies: { findings: [] }, ...over } })
const issueOf = (r: unknown, seen = new Set<string>(), limit?: number) => buildIssue({ report: r, repo: 'o/r', seen, day: '4 January 2027', ...(limit && { limit }) })
const id = (n: number) => `c-${n.toString(16).padStart(16, '0')}`

describe('every action is pinned by its commit (#1115)', () => {
  // A tag can be moved to other code; a commit can't. Dependabot moves the commit and the version beside it
  for (const f of files) {
    it(f, () => {
      const loose = read(f).split('\n').filter(l => /^\s*(- )?uses:/.test(l) && !/uses: \.\/\.github\/actions\//.test(l) && !/uses: [\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l))
      expect(loose).toEqual([])
    })
  }
  it('our own actions use no other (they come with the checkout, so they need no pin)', () => {
    const own = join(root, '.github/actions')
    for (const a of readdirSync(own)) expect(readFileSync(join(own, a, 'action.yml'), 'utf8'), a).not.toMatch(/^\s*(- )?uses:/m)
  })
  it('and every scanner by an exact version and sha256', () => {
    for (const [name, t] of Object.entries(TOOLS) as Array<[string, { version: string, from: string, files: Record<string, string[]> }]>) {
      expect(t.version, name).toMatch(/^\d+\.\d+\.\d+$/)
      expect(t.from, name).toMatch(new RegExp(`^https://github\\.com/.+/v${t.version.replace(/\./g, '\\.')}/$`))
      for (const [, sha] of Object.values(t.files)) expect(sha, name).toMatch(/^[0-9a-f]{64}$/)
    }
    expect(RULES.commit).toMatch(/^[0-9a-f]{40}$/)
  })
})

describe('the weekly workflow', () => {
  const doc = parse(read('security-scan.yml'))
  it('runs once a week or by hand, never on a push or a pull request (D68)', () => {
    expect(Object.keys(doc.on).sort()).toEqual(['schedule', 'workflow_dispatch'])
    expect(doc.on.schedule).toHaveLength(1)
    expect(doc.on.schedule[0].cron).toMatch(/^\d+ \d+ \* \* [0-6]$/)
  })
  it('gives the scanners a read-only token and no secrets', () => {
    expect(doc.permissions).toEqual({})
    expect(doc.jobs.scan.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(doc.jobs.scan)).not.toMatch(/secrets\.|github\.token|GH_TOKEN|GITHUB_TOKEN/)
    expect(doc.jobs.scan.steps[0].with['persist-credentials']).toBe(false)
  })
  it('opens the issue in a job that runs no scanner', () => {
    expect(doc.jobs.report.permissions).toEqual({ contents: 'read', issues: 'write' })
    expect(doc.jobs.report.steps.filter((s: { run?: string }) => s.run).map((s: { run: string }) => s.run)).toEqual(['node scripts/security-scan.mjs --issue security-report.json'])
    expect(read('security-scan.yml')).not.toMatch(/secrets\./)
  })
})

describe('a scanner', () => {
  it('sees none of our keys, and no setting that would send a found secret out', () => {
    expect(scannerEnv({ PATH: '/bin', SMTP_PASS: 'x', REDIS_URL: 'x', SOMETHING_NEW: 'x', HTTPS_PROXY: 'p', GH_TOKEN: 'x', GITHUB_REPOSITORY: 'o/r', NUXT_SITE_ENV: 'x', NUXT_PAYSTACK_SECRET_KEY: 'x', BETTERLEAKS_VALIDATE: 'true', SUPABASE_DATABASE_URL: 'x', OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: '/db' })).toEqual({ PATH: '/bin', HTTPS_PROXY: 'p', OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: '/db' })
  })
  it('is never run for a machine it has no pinned build for', () => {
    expect(() => install('betterleaks', { platform: 'sunos-x64' })).toThrow(/no pinned build/)
  })
  it('that isn\'t the pinned file is refused and thrown away', () => {
    const cache = mkdtempSync(join(tmpdir(), 'scan-test-'))
    const sha = createHash('sha256').update('the real one').digest('hex')
    const tools = { tool: { version: '1.0.0', from: 'https://localhost/', bin: 'tool', files: { 'linux-x64': ['tool', sha] } } }
    const dir = join(cache, `tool-${sha.slice(0, 12)}`)
    const put = (words: string) => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'tool'), words) }
    put('something else')
    expect(() => install('tool', { platform: 'linux-x64', cache, tools })).toThrow(/isn't the pinned file/)
    expect(existsSync(dir)).toBe(false)
    put('the real one')
    expect(install('tool', { platform: 'linux-x64', cache, tools })).toBe(join(dir, 'tool'))
  })
  it('that misses a planted flaw is noticed', () => {
    const at = (path: string, line: number) => ({ path, line, packages: [] })
    const server = [1, 2, 3].map(n => at('app/server.ts', n))
    const all = { secrets: { findings: ['paystack.ts', 'database.ts', 'env.ts', 'merged.ts'].map(f => at(f, 1)) }, code: { findings: [at('app/Page.vue', 2), at('app/Page.vue', 6), ...server] }, dependencies: { findings: [{ packages: ['lodash 4.17.15'] }] } }
    expect(missed(all)).toEqual({ secrets: [], code: [], dependencies: [] })
    expect(missed({ ...all, code: { findings: [at('app/Page.vue', 6), ...server] }, dependencies: { findings: [] } })).toEqual({ secrets: [], code: ['app/Page.vue:2'], dependencies: ['lodash 4.17.15'] })
  })
})

describe('what a scanner reports', () => {
  it('a secret once, by the first place it is in, and never its value', () => {
    const f = (sha: string, day: string, path: string, confidence = 'high') => ({ rule_id: 'stripe-access-token', confidence, match: { full: 'key=LEAKED', value: 'LEAKED', fingerprint: 'f1' }, attributes: { 'git.sha': sha, 'git.committer_date': day, 'git.author_email': 'someone@example.com' }, location: { path, start_line: 4 } })
    const { findings, lower } = secretFindings({ findings: [f('b'.repeat(40), '2026-12-02', 'b.ts'), f('a'.repeat(40), '2026-12-01', 'a.ts'), f('c'.repeat(40), '2026-12-03', 'c.ts', 'low')] })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ path: 'a.ts', line: 4, commit: 'a'.repeat(40), places: 2 })
    expect(lower).toBe(1)
    expect(secretFindings({ findings: [f('c'.repeat(40), '2026-12-03', 'c.ts', 'low')] }).unsure).toEqual(['stripe-access-token at c.ts:4'])
    expect(JSON.stringify(findings)).not.toMatch(/LEAKED|f1|someone/)
  })

  it('a secret in a merge only when the merge wrote it, not when it came with develop', () => {
    const at = (sha: string, line: number) => ({ attributes: { 'git.sha': sha }, location: { path: 'a.ts', start_line: line } })
    const parents = (c: string) => c === 'merge' ? ['mine', 'develop'] : ['one']
    const files: Record<string, string[]> = { merge: ['x', 'from develop', 'typed in the merge'], mine: ['x'], develop: ['from develop', 'x'] }
    const read = (c: string) => files[c] ?? null
    expect(ownLines([at('merge', 2), at('merge', 3), at('plain', 1)], parents, read)).toEqual([at('merge', 3), at('plain', 1)])
    expect(ownLines([at('merge', 9)], parents, read)).toHaveLength(1)
  })

  it('a risky pattern by its line of code, so moving it down the file isn\'t news', () => {
    const r = (line: number, path = 'head/a.vue.ts', extra = {}) => ({ check_id: 'x.scripts.ours-eval', path, start: { line }, extra: { severity: 'ERROR', message: 'ours', metadata: { category: 'security', confidence: 'HIGH', ...extra } } })
    const first = codeFindings({ results: [r(2)] }, 'head', () => '  eval(x)').findings
    const moved = codeFindings({ results: [r(9)] }, 'head', () => 'eval(x)').findings
    expect(first[0]).toMatchObject({ rule: 'ours-eval', path: 'a.vue', line: 2, words: 'ours' })
    expect(moved[0].id).toBe(first[0].id)
    // The same line twice is two findings; another scan's folder, style rules and unsure ones are none
    expect(new Set(codeFindings({ results: [r(2), r(9)] }, 'head', () => 'eval(x)').findings.map((f: { id: string }) => f.id)).size).toBe(2)
    expect(codeFindings({ results: [r(2, 'base/a.ts'), r(2, 'head/a.ts', { category: 'correctness' }), r(2, 'head/a.ts', { confidence: 'LOW' })] }, 'head', () => 'x')).toEqual({ findings: [], lower: 1, partial: 0 })
    expect(codeFindings({ results: [], errors: [{ path: 'head/a.ts' }, { path: 'head/a.ts' }, { path: 'base/b.ts' }] }, 'head', () => 'x').partial).toBe(1)
  })

  it('and never Semgrep\'s own words, which its licence keeps from being passed on', () => {
    const { findings } = codeFindings({ results: [{ check_id: 'cache.semgrep-rules.javascript.lang.some-rule', path: 'head/a.ts', start: { line: 1 }, extra: { severity: 'WARNING', message: 'Semgrep wrote this', metadata: { category: 'security', confidence: 'MEDIUM' } } }] }, 'head', () => 'x')
    expect(findings[0].rule).toBe('javascript.lang.some-rule')
    expect(JSON.stringify(findings)).not.toContain('Semgrep wrote this')
  })

  it('a flaw once, with every package it is in', () => {
    const p = (name: string, dev: boolean) => ({ package: { name, version: '1.0.0' }, dependency_groups: dev ? ['dev'] : undefined, groups: [{ ids: ['GHSA-aaaa'], aliases: ['CVE-1'], max_severity: '7.5' }], vulnerabilities: [{ id: 'GHSA-aaaa', summary: 'Bad', affected: [{ package: { name }, ranges: [{ events: [{ introduced: '0' }, { fixed: '1.0.1' }] }] }] }] })
    const { findings } = dependencyFindings({ results: [{ packages: [p('b', true), p('a', false)] }] })
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: 'GHSA-aaaa', severity: 'high', packages: ['a 1.0.0', 'b 1.0.0'], fixed: ['1.0.1'], dev: false })
  })

  it('the same flaw in a newer version isn\'t news, and one of two advisories that is ours keeps both', () => {
    const p = (version: string, fixes: string[]) => ({ results: [{ packages: [{ package: { name: 'a', version }, groups: [{ ids: fixes.map((_, i) => `GHSA-${i}`), max_severity: '5' }], vulnerabilities: fixes.map((fixed, i) => ({ id: `GHSA-${i}`, summary: 's', affected: [{ package: { name: 'a' }, ranges: [{ events: [{ introduced: '0' }, { fixed }] }] }] })) }] }] })
    const ids = (r: unknown) => dependencyFindings(r).findings.map((f: { id: string }) => f.id)
    expect(ids(p('1.0.0', ['2.0.0']))).toEqual(ids(p('1.0.1', ['2.0.0'])))
    expect(ids(p('1.5.0', ['1.0.0', '2.0.0']))).toHaveLength(1)
    expect(ids(p('1.5.0', ['1.0.0', '1.2.0']))).toHaveLength(0)
  })

  it('leaves out Nuxt 4 for a flaw GitHub says ends below it (28 Dec 2026, GHSA-f3x9-2chm-73c8)', () => {
    const range = (from: string, fixed?: string, note?: string) => ({ package: { name: 'nuxt' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: from }, ...(fixed ? [{ fixed }] : [])] }], ...(note && { database_specific: { last_known_affected_version_range: note } }) })
    const real = [range('4.0.0', '4.6.4'), range('3.0.0', undefined, '< 4.0.0')]
    expect(outside(real, 'nuxt', '4.7.1')).toBe(true)
    expect(outside(real, 'nuxt', '4.6.3')).toBe(false)
    expect(outside(real, 'nuxt', '3.20.0')).toBe(false)
    // No end given, a pinned list, or words it can't read: it stays
    expect(outside([range('3.0.0')], 'nuxt', '4.7.1')).toBe(false)
    expect(outside([range('3.0.0', undefined, 'before four')], 'nuxt', '4.7.1')).toBe(false)
    expect(outside([{ ...range('3.0.0', '4.0.0'), versions: ['4.7.1'] }], 'nuxt', '4.7.1')).toBe(false)
    expect(outside([], 'nuxt', '4.7.1')).toBe(false)
    // 2.0.0-rc.24 comes before 2.0.0, so a fix in 2.0.0 isn't in it
    expect(outside([range('0', '2.0.0')], 'nuxt', '2.0.0-rc.24')).toBe(false)
    // A version one step past "<= 11.0.9", and that version itself
    expect(outside([range('11.0.6', undefined, '<= 11.0.9')], 'nuxt', '11.0.10')).toBe(true)
    expect(outside([range('11.0.6', undefined, '<= 11.0.9')], 'nuxt', '11.0.9')).toBe(false)
  })

  it('counts what is unsure, and lists what doesn\'t say how sure it is', () => {
    expect(['low', 'medium', 'HIGH', undefined].map(c => sure(c))).toEqual([false, true, true, true])
  })
})

describe('a Vue file\'s script', () => {
  it('keeps its line numbers, and leaves the template out', () => {
    expect(vueScript('<template>\n  <p>eval(x)</p>\n</template>\n<script setup lang="ts">\nconst a = 1\n</script>\n<script>\nb()\n</script>\n')).toBe('\n\n\n\nconst a = 1\n\n\nb()\n\n')
    expect(vueScript('<template><p /></template>')).toBeNull()
  })
})

describe('the weekly issue', () => {
  it('isn\'t opened when nothing is new', () => {
    expect(issueOf(report([]))).toBeNull()
    expect(issueOf(report([finding()]), new Set([finding().id]))).toBeNull()
  })

  it('lists only what is new, and marks it so next week leaves it out', () => {
    const issue = issueOf(report([finding({ id: id(1) }), finding({ id: id(2), path: 'app/y.ts' })]), new Set([id(1)]))!
    expect(issue.title).toBe('Security scan, 4 January 2027: 1 new finding')
    expect(issue.body).toContain('app/y.ts')
    expect(issue.body).not.toContain('app/x.ts')
    expect(known([{ state: 'open', labels: [{ name: LABEL }], body: issue.body }])).toEqual(new Set([id(2)]))
  })

  it('is a one-way door when a finding is in payments, sign-in or the AI gateway', () => {
    const labels = (f: unknown) => issueOf(report([f]))!.labels
    for (const path of ['layers/payments/app/x.vue', 'layers/auth/app/pages/signin/index.vue', 'layers/concierge/server/utils/x.ts', 'server/utils/auth.ts', 'layers/booking/server/utils/settleCharge.ts',
      // Files the docs guard's own list leaves out (the fresh review of #1167)
      'server/api/auth/[...all].ts', 'server/database/schema/auth.ts', 'server/plugins/bootstrap.ts', 'server/api/permissions/check.post.ts', 'server/api/org/invite.post.ts', 'layers/settings/app/components/settings/TwoFactorCard.vue',
      'layers/booking/server/api/host/[slug]/in-stay/items/[id]/refund.post.ts', 'layers/booking/server/api/in-stay/[code]/orders/[id]/pay.post.ts', 'layers/booking/server/api/admin/host-payouts/[slug]/write-off.post.ts', 'layers/booking/server/plugins/payouts.ts', 'layers/booking/server/utils/chargeShares.ts', 'layers/booking/server/utils/moneyIn.ts']) expect(labels(finding({ path })), path).toContain('one-way-door')
    expect(labels(finding({ path: 'layers/themes/app/pages/index.vue' }))).toEqual(['bug', 'area:platform', LABEL])
    expect(doorsOf({ scan: 'secrets', path: 'docs/x.md' })).toEqual(['Secrets and env'])
    expect(doorsOf({ scan: 'dependencies', packages: ['better-auth 1.7.30'] })).toEqual(['Auth, permissions and RLS'])
    expect(doorsOf({ scan: 'dependencies', packages: ['better-authority 1.0.0'] })).toEqual([])
  })

  it('marks only what it lists: the rest come the week after', () => {
    const issue = issueOf(report([1, 2, 3].map(n => finding({ id: id(n) }))), new Set(), 2)!
    expect(issue.body).toContain('1 more are left')
    expect(known([{ state: 'open', labels: [LABEL], body: issue.body }]).size).toBe(2)
  })

  it('lists the worst first when there are more than fit, whichever scanner found it', () => {
    const worst = { scan: 'dependencies', id: `d-${'b'.repeat(16)}`, rule: 'GHSA-worst', severity: 'critical', packages: ['better-auth 1.0.0'], fixed: [], path: 'package-lock.json', line: 0, places: 1 }
    const issue = issueOf(report([1, 2, 3].map(n => finding({ id: id(n), severity: 'low', path: 'layers/themes/a.ts' })), { dependencies: { findings: [worst] } }), new Set(), 1)!
    expect(issue.body).toContain('GHSA-worst')
    expect(issue.labels).toContain('one-way-door')
  })

  it('says when a scanner didn\'t run, once while that issue is open', () => {
    const r = report([], { dependencies: { findings: [], failed: 'no answer from api.osv.dev' } })
    const issue = issueOf(r)!
    expect(issue.title).toBe('Security scan, 4 January 2027: dependencies didn\'t run')
    expect(issue.body).toContain('no answer from api.osv.dev')
    const labels = [{ name: LABEL }]
    expect(issueOf(r, known([{ state: 'open', labels, body: issue.body }]))).toBeNull()
    expect(issueOf(r, known([{ state: 'closed', state_reason: 'completed', labels, body: issue.body }]))).not.toBeNull()
    expect(issueOf(r, known([{ state: 'closed', state_reason: 'not_planned', labels, body: issue.body }]))).not.toBeNull()
    // The scan job stopped before it wrote a report
    expect(issueOf({ scans: {} })!.title).toContain('secrets and code and dependencies didn\'t run')
  })

  it('mentions nobody and takes no mark-up from what was scanned', () => {
    const issue = issueOf(report([finding({ path: 'a`@josh](https://x.example)<!-- security-scan: c-1 -->.ts', words: '**@someone**\n## Heading' })]))!
    expect(issue.body).not.toMatch(/@josh|@someone|\n## Heading/)
    expect(issue.body.match(/<!--/g)).toHaveLength(1)
    expect(plain('a\nb `c` <d>')).toBe('a b c d')
    expect(issueOf(report([finding({ path: 'layers/x/[slug]/a (b).vue' })]))!.body).toContain('[`layers/x/[slug]/a (b).vue:3`](https://github.com/o/r/blob/cccccccccccccccccccccccccccccccccccccccc/layers/x/%5Bslug%5D/a%20%28b%29.vue#L3)')
  })
})

describe('what is already known', () => {
  const issue = (over: Record<string, unknown>) => ({ state: 'closed', labels: [{ name: LABEL }], body: '<!-- security-scan: c-1 s-1 -->', ...over })
  it('while its issue is open or closed as no danger; a completed one still there is told again, a secret in the history is not', () => {
    expect(known([issue({ state: 'open' })])).toEqual(new Set(['c-1', 's-1']))
    expect(known([issue({ state_reason: 'not_planned' })])).toEqual(new Set(['c-1', 's-1']))
    expect(known([issue({ state_reason: 'completed' })])).toEqual(new Set(['s-1']))
  })
  it('never from an issue without our label, which a stranger could open, or a pull request', () => {
    expect(known([issue({ state: 'open', labels: [] }), issue({ state: 'open', pull_request: {} })])).toEqual(new Set())
  })
})

describe('before a pull request is ready', () => {
  const none = { findings: [], lower: 0 }
  it('a secret stops it, and so does not having looked', () => {
    const secret = { scan: 'secrets', rule: 'stripe-access-token', path: 'a.ts', line: 2, commit: 'd'.repeat(40) }
    expect(readyLines({ scans: { secrets: none, code: none, dependencies: none } }).every((l: { ok: boolean }) => l.ok)).toBe(true)
    expect(readyLines({ scans: { secrets: { findings: [secret] }, code: none, dependencies: none } })[0]).toMatchObject({ ok: false, line: 'secret scan of this branch\'s commits: 1 found' })
    expect(readyLines({ scans: { secrets: { ...none, failed: 'no download' }, code: none, dependencies: none } })[0].ok).toBe(false)
  })
  it('a pattern or a dependency is named for a person to read', () => {
    const lines = readyLines({ scans: { secrets: none, code: { findings: [finding()] }, dependencies: { ...none, failed: 'refused' } } })
    expect(lines[1]).toMatchObject({ ok: true, line: 'code scan of the changed files: 1 to look at: ours-eval at app/x.ts:3' })
    expect(lines[2].line).toBe('dependency scan: didn\'t run here, the weekly scan covers it (refused)')
  })
  it('what the secret scan can\'t tell is shown, not passed as nothing', () => {
    const [line] = readyLines({ scans: { secrets: { ...none, unsure: ['generic-password at a.ts:3'] }, code: none, dependencies: none } })
    expect(line).toMatchObject({ ok: true, line: 'secret scan of this branch\'s commits: none found, and 1 it can\'t tell, to look at: generic-password at a.ts:3' })
  })
})
