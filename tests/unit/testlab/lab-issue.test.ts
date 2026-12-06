// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { issueBody, issueTitle, type IssueSource } from '../../../layers/testlab/shared/utils/labIssue'

const s: IssueSource = {
  planName: 'Senchi test plan: the planner', number: 'A1', title: 'Open a lake day-out', result: 'fail', build: '0.2.0 abc1234',
  deviceModel: 'Spark 20', os: 'Android 13', browser: 'chrome', network: 'patchy', downMbps: 1.4, town: 'Kasoa',
  steps: '1. Opened the planner\n2. Tapped keep\n3. Nothing happened', notes: null, reviewNote: 'Seen on 3G only', screenshots: 2, recordingUrl: null,
  reportUrl: 'https://example.com/admin/82brands/system/test-lab?report=r1'
}

describe('tester-report issue (#281)', () => {
  it('titles it from the test and the first step', () => {
    expect(issueTitle(s)).toBe('[Test A1] Open a lake day-out: Opened the planner')
    expect(issueTitle({ ...s, result: 'blocked', steps: null, notes: null })).toBe('[Test A1] Open a lake day-out (blocked): Open a lake day-out')
  })
  it('carries the fields of the issue form and links back, with no screenshots or tester name', () => {
    const b = issueBody(s)
    expect(b).toContain('**Test plan and test number:** Senchi test plan: the planner, A1')
    expect(b).toContain('**Network:** Patchy, 1.4 Mbps down; Kasoa')
    expect(b).toContain('2 screenshots in the [Test Lab report](https://example.com/admin/82brands/system/test-lab?report=r1)')
    expect(b).toContain('**Reviewer:** Seen on 3G only')
    expect(b).not.toMatch(/\/api\/lab\/evidence/)
  })
})
