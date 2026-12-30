import { githubRepo } from '../../../testlab/server/utils/github'

/**
 * What the weekly security scan found (#1115), read from the issues it opens
 * on GitHub: the marks at the end of each and no words of it, since the issue
 * is where a finding is described. The repository is public, so no key is
 * needed; the Test Lab's is sent when it is there, for its higher limit.
 */
/** Our repository's page, where its issues and pull requests are read */
export const repoPage = () => `https://github.com/${githubRepo()}`
/** One finding: secrets, code or dependencies. `x-` marks a scan that didn't run, which is no finding */
const FINDING = /^[scd]-[0-9a-f]{16}$/
const MARK = /<!-- security-scan: ([a-z0-9 -]+) -->/g
export interface ScanIssue { number: number, createdAt: Date, findings: string[] }

interface GithubIssue { number: number, created_at: string, state_reason?: string | null, body?: string | null, pull_request?: unknown }
/** The findings each issue lists; one closed as "not planned" was looked at and is no danger to us */
export const scanIssues = (issues: GithubIssue[]): ScanIssue[] => issues.filter(i => !i.pull_request && i.state_reason !== 'not_planned').map(i => ({
  number: i.number, createdAt: new Date(i.created_at), findings: [...new Set([...String(i.body ?? '').matchAll(MARK)].flatMap(m => m[1]!.split(' ')).filter(f => FINDING.test(f)))]
})).filter(i => i.findings.length)

/** The scan's issues since a moment; throws when GitHub doesn't answer */
export async function readScan(since: Date): Promise<ScanIssue[]> {
  const base = (process.env.NUXT_GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '')
  const token = process.env.NUXT_GITHUB_ISSUES_TOKEN
  const res = await fetch(`${base}/repos/${githubRepo()}/issues?labels=security-scan&state=all&per_page=100&since=${encodeURIComponent(since.toISOString())}`, {
    headers: { 'accept': 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'show-up-and-go', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(15_000)
  })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  return scanIssues(await res.json() as GithubIssue[]).filter(i => i.createdAt >= since)
}

/** What a finding is to the records there are: `closed` is when its record closed, null while it is open */
export interface KnownFinding { findings: string[], closedAt: Date | null, waits: boolean }
/**
 * Which of an issue's findings are news. A person who splits the scan's issue
 * into one for each finding tells nothing new. A finding listed again after its
 * record closed came back; anything never seen is new.
 */
export function newsIn(issue: ScanIssue, known: KnownFinding[]): { back: string[], fresh: string[] } {
  const mine = (f: string) => known.filter(k => k.findings.includes(f))
  const covered = (f: string) => mine(f).some(k => !k.closedAt || issue.createdAt <= k.closedAt)
  const left = issue.findings.filter(f => !covered(f))
  const back = left.filter(f => mine(f).some(k => k.waits))
  return { back, fresh: left.filter(f => !back.includes(f)) }
}
