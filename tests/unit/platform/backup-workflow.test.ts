import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

/**
 * Production's nightly backup (#579, D245): what must stay true of the
 * workflow and its script. The dump holds guests' contact details and the
 * repository is public, so nothing but the age-encrypted file is ever
 * written or uploaded.
 */
const root = join(__dirname, '../../..')
const wf = readFileSync(join(root, '.github/workflows/backup.yml'), 'utf8')
const doc = parse(wf) as { on: { schedule?: Array<{ cron: string }> }, jobs: Record<string, { steps: Array<{ name?: string, uses?: string, if?: string, run?: string, with?: Record<string, unknown> }> }> }
const steps = Object.values(doc.jobs).flatMap(j => j.steps)
const script = readFileSync(join(root, 'scripts/db-backup.sh'), 'utf8')

describe('nightly production backup (D245)', () => {
  it('runs every night', () => {
    expect(doc.on.schedule?.[0]?.cron).toMatch(/^\d+ \d+ \* \* \*$/)
  })
  it('uploads only the encrypted file, kept 14 days', () => {
    const uploads = steps.filter(s => s.uses?.startsWith('actions/upload-artifact'))
    expect(uploads).toHaveLength(1)
    expect(uploads[0]!.with).toMatchObject({ path: 'backup/*.dump.age', 'retention-days': 14, 'if-no-files-found': 'error' })
  })
  it('dumps only through the script, which pipes pg_dump straight into age', () => {
    // A command line that runs pg_dump (not a comment, not --version) only in the script
    expect(steps.filter(s => /^\s*[^#\n]*\bpg_dump\s+(?!--version)/m.test(s.run ?? ''))).toHaveLength(0)
    expect(script).toMatch(/pg_dump "\$DATABASE_URL" --format=custom[^\n]*\\\n\s*\| tee [^\n]*\\\n\s*\| age --encrypt --recipient "\$AGE_RECIPIENT" --output "\$out"/)
    expect(script).not.toMatch(/pg_dump[^\n|]*(\s-f\s|--file)/)
    expect(script).toMatch(/^set -euo pipefail$/m)
  })
  it('fails on an empty dump and emails the attention addresses when anything fails', () => {
    expect(script).toContain("' TABLE DATA public booking '")
    const mail = steps.find(s => s.if === 'failure()')
    expect(mail?.run).toContain('https://api.resend.com/emails')
  })
})
