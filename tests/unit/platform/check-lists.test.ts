/**
 * #1378: a check compares with the list in the code, so a new template or a new
 * dashboard page needs no edit to the check.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TEMPLATE_NAMES } from '../../../layers/messaging/shared/utils/templates'
import { BACKOFFICE_PAGES } from '../../../scripts/lib/backoffice-pages.mjs'

const root = join(__dirname, '../../..')
const script = (name: string) => readFileSync(join(root, 'scripts', name), 'utf8')

describe('lists the checks take from the code (#1378)', () => {
  it('plain node, as a check runs it, can read the templates', () => {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', 'const t = await import(\'./layers/messaging/shared/utils/templates.ts\'); process.stdout.write(JSON.stringify(t.TEMPLATE_NAMES))'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    expect(JSON.parse(out)).toEqual(TEMPLATE_NAMES)
  })

  it('whatsapp-check compares with them, never with a number', () => {
    const s = script('whatsapp-check.mjs')
    expect(s).toContain('TEMPLATE_NAMES')
    expect(s).not.toMatch(/templates\??\.length === \d/)
  })

  it('the dashboard sweep opens the back office\'s own list of pages', () => {
    const s = script('ui-sweep.mjs')
    expect(s).toContain('const allPages = BACKOFFICE_PAGES')
    // A sheet is opened only on a page the sweep visits
    const sheets = [...s.slice(s.indexOf('const SHEETS'), s.indexOf('\n', s.indexOf('const SHEETS'))).matchAll(/'(\/admin\/[^']+)':/g)].map(m => m[1])
    expect(sheets.length).toBeGreaterThan(0)
    expect(sheets.filter(p => !BACKOFFICE_PAGES.includes(p!))).toEqual([])
  })

  it('that list holds the addresses the sweep\'s own list had, where a page differs by organisation or article', () => {
    const had = ['/admin/82brands', '/admin/82brands/help', '/admin/82brands/help/payments-console', '/admin/82brands/whats-new', '/admin/senchi/help/catalogue', '/admin/senchi/settings/audit-log', '/admin/senchi/settings/organizations', '/admin/senchi/settings/roles']
    expect(had.filter(p => !BACKOFFICE_PAGES.includes(p))).toEqual([])
  })
})
