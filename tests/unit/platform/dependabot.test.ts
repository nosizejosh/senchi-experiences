import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

/**
 * A release taken over by an attacker is usually found and pulled within days
 * (#1172), so Dependabot waits before it offers one. Security updates are not
 * held back by a cooldown.
 */
interface Update { 'package-ecosystem': string, 'cooldown'?: { 'default-days'?: number } }
const config = parse(readFileSync(join(__dirname, '../../../.github/dependabot.yml'), 'utf8')) as { updates: Update[] }

describe('Dependabot waits before it offers a release', () => {
  it('every ecosystem waits 7 days', () => {
    expect(config.updates.length).toBeGreaterThan(1)
    for (const u of config.updates) expect(u.cooldown?.['default-days'], u['package-ecosystem']).toBe(7)
  })
})
