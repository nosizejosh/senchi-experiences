/**
 * The GitHub issue an accepted tester failure becomes (#281), in the shape of
 * the tester-report issue form. Never the tester's name, contact details or
 * screenshots: the issue links back to the report instead (D64).
 */
export interface IssueSource {
  planName: string, number: string, title: string, result: string, build: string
  deviceModel: string, os: string | null, browser: string, network: string, downMbps: number, town: string
  steps: string | null, notes: string | null, reviewNote: string | null, screenshots: number, recordingUrl: string | null, reportUrl: string
}

const NET: Record<string, string> = { 'wifi': 'Wi-Fi', '4g': '4G', '3g': '3G', 'patchy': 'Patchy' }

export function issueTitle(s: IssueSource) {
  const first = (s.steps ?? s.notes ?? '').split('\n').map(l => l.replace(/^\s*\d+[.)]\s*/, '').trim()).find(Boolean) ?? s.title
  const what = first.length > 70 ? `${first.slice(0, 69)}…` : first
  return `[Test ${s.number}] ${s.title}${s.result === 'blocked' ? ' (blocked)' : ''}: ${what}`
}

export function issueBody(s: IssueSource) {
  return [
    `**Test plan and test number:** ${s.planName}, ${s.number} (${s.title})`,
    `**Result:** ${s.result === 'blocked' ? 'Blocked' : 'Fail'}`,
    `**Build:** ${s.build}`,
    `**Device:** ${s.deviceModel}${s.os ? `, ${s.os}` : ''}, ${s.browser}`,
    `**Network:** ${NET[s.network] ?? s.network}, ${s.downMbps} Mbps down; ${s.town}`,
    '',
    '**Steps to reproduce and what happened**',
    s.steps || '(none given)',
    ...(s.notes ? ['', `**Notes:** ${s.notes}`] : []),
    ...(s.reviewNote ? ['', `**Reviewer:** ${s.reviewNote}`] : []),
    '',
    `**Expected:** see test ${s.number} in the plan.`,
    `**Evidence:** ${s.screenshots} screenshot${s.screenshots === 1 ? '' : 's'}${s.recordingUrl ? ` and a recording (${s.recordingUrl})` : ''} in the [Test Lab report](${s.reportUrl}) (sys-admins).`,
    '',
    '_Opened from the Test Lab (D64)._'
  ].join('\n')
}
