/**
 * Organisation file stores (#267, D164): what is taken is told by the bytes,
 * names can't carry paths or markup, and only owners, admins and sys-admins use them.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canUseOrgFiles, ORG_FILE_MAX_BYTES, safeFileName, sniffFileType } from '../../../layers/files/shared/utils/orgFiles'

const bytes = (...b: number[]) => new Uint8Array(b)
const text = (s: string) => new TextEncoder().encode(s)
const root = join(__dirname, '../../..')

describe('sniffFileType', () => {
  it('knows PDFs and the three photo types by their first bytes', () => {
    expect(sniffFileType(text('%PDF-1.7\n…'))).toBe('application/pdf')
    expect(sniffFileType(bytes(0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10))).toBe('image/jpeg')
    expect(sniffFileType(bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0))).toBe('image/png')
    expect(sniffFileType(text('RIFF\u0000\u0000\u0000\u0000WEBPVP8 '))).toBe('image/webp')
  })

  it('refuses anything else, whatever it is called', () => {
    expect(sniffFileType(text('MZ\u0090\u0000'))).toBeNull() // a Windows program
    expect(sniffFileType(text('<html><script>alert(1)</script>'))).toBeNull()
    expect(sniffFileType(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(sniffFileType(text('RIFF\u0000\u0000\u0000\u0000WAVEfmt '))).toBeNull()
    expect(sniffFileType(text('%PD'))).toBeNull()
    expect(sniffFileType(new Uint8Array())).toBeNull()
  })

  it('caps a file at 10 MB', () => {
    expect(ORG_FILE_MAX_BYTES).toBe(10_485_760)
  })
})

describe('safeFileName', () => {
  it('drops folders, quotes and control characters and ends in the real extension', () => {
    expect(safeFileName('C:\\Users\\Kofi\\Dodi GTA licence 2027.PDF', 'application/pdf')).toBe('Dodi GTA licence 2027.pdf')
    expect(safeFileName('../../etc/passwd', 'image/png')).toBe('passwd.png')
    expect(safeFileName('"><img src=x onerror=alert(1)>.jpg', 'image/jpeg')).toBe('img src=x onerror=alert(1).jpg')
    expect(safeFileName('photo.exe', 'image/jpeg')).toBe('photo.jpg')
    expect(safeFileName('', 'application/pdf')).toBe('file.pdf')
    expect(safeFileName('a'.repeat(300), 'application/pdf')).toHaveLength(114)
  })
})

describe('canUseOrgFiles', () => {
  it('lets owners, admins and sys-admins in, and nobody else', () => {
    expect(canUseOrgFiles('owner', false)).toBe(true)
    expect(canUseOrgFiles('admin', false)).toBe(true)
    expect(canUseOrgFiles('member', false)).toBe(false)
    expect(canUseOrgFiles(null, false)).toBe(false)
    expect(canUseOrgFiles(null, true)).toBe(true)
  })
})

describe('the routes', () => {
  const dir = join(root, 'layers/files/server/api/org/files')
  it.each(['index.get.ts', 'index.post.ts', '[id].get.ts', '[id].delete.ts'])('%s checks access first (requireOrgFiles)', (f) => {
    const src = readFileSync(join(dir, f), 'utf8')
    const body = src.slice(src.indexOf('defineEventHandler'))
    expect(body.split('\n').find(l => l.includes('await'))).toContain('requireOrgFiles(event)')
  })

  it('never return a storage path or link to the browser', () => {
    const list = readFileSync(join(dir, 'index.get.ts'), 'utf8')
    expect(list).not.toMatch(/file\.(path|url|fileName)\b/)
  })

  it('the starter\'s open upload routes are gone', () => {
    expect(() => readFileSync(join(root, 'server/api/file/upload.post.ts'))).toThrow()
  })
})
