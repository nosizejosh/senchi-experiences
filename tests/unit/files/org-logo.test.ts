import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isBrowserOnlyAddress, orgLogoAddress, orgLogoKey, shownLogo } from '../../../layers/files/shared/utils/orgLogo'

const page = (name: string) => readFileSync(join(process.cwd(), 'layers/settings/app/pages/admin/[tenant_slug]/settings', name), 'utf8')

describe('organisation logos (#751)', () => {
  it('turns our own address, and nothing else, into a storage key', () => {
    expect(orgLogoKey(orgLogoAddress('org_1', 'logo_2'))).toBe('org-logos/org_1/logo_2.webp')
    for (const other of [null, '', 'https://example.com/a.png', 'blob:https://x/1', '/api/org-logo/../x', '/api/org-logo/a/b/c', '/api/org-logo/a%2F/b']) {
      expect(orgLogoKey(other), String(other)).toBeNull()
    }
  })

  it('knows an address only one browser can read', () => {
    expect(isBrowserOnlyAddress('blob:https://app.example/1234')).toBe(true)
    expect(isBrowserOnlyAddress('  DATA:image/png;base64,AAAA')).toBe(true)
    expect(isBrowserOnlyAddress('https://example.com/blob.png')).toBe(false)
    expect(shownLogo('blob:https://app.example/1234')).toBeUndefined()
    expect(shownLogo('https://example.com/a.png')).toBe('https://example.com/a.png')
  })

  it.each(['organization.vue', 'organizations.vue'])('%s uploads the chosen file instead of saving a blob: address', (name) => {
    const source = page(name)
    expect(source).not.toContain('createObjectURL')
    expect(source).toContain("'/api/org/logo'")
  })
})
