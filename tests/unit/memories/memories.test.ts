/**
 * Memories (#133, D208 to D211, D240 to D243): the rules the album's page and
 * server share, the zip of Save everything, and the jobs' dates and words.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MEMORY_DEFAULTS, albumLimitsOf, limitWords } from '../../../layers/memories/shared/utils/memoryLimits'
import { albumState, anniversaryOf, inviteExpiry, anniversaryText, clipLength, mayDestroy, scrubMemory, creditName, isoMediaSeconds, kindOf, sniffMemoryType, stopAt, takenTime, wall, MEMORY_WORDS, type WallItem } from '../../../layers/memories/shared/utils/memories'
import { crc32, memoryParts, zipStream } from '../../../layers/memories/server/utils/zip'
import { pushAllowed } from '../../../server/utils/push'


const bytes = (...b: number[]) => new Uint8Array(b)
const ascii = (s: string) => [...s].map(c => c.charCodeAt(0))

/** An ISO media box: 4-byte size, 4-letter type, content */
function box(type: string, content: number[]): number[] {
  const size = 8 + content.length
  return [size >>> 24 & 255, size >>> 16 & 255, size >>> 8 & 255, size & 255, ...ascii(type), ...content]
}
const u32 = (n: number) => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255]
/** A movie header (version 0): flags, created, modified, timescale, duration, then the rest */
const mvhd0 = (scale: number, duration: number) => box('mvhd', [0, 0, 0, 0, ...u32(0), ...u32(0), ...u32(scale), ...u32(duration), ...Array(80).fill(0)])

describe('what an item is, by its bytes (D209)', () => {
  it('knows photos and clips by their first bytes, never the name', () => {
    expect(sniffMemoryType(bytes(0xFF, 0xD8, 0xFF, 0xE0))).toBe('image/jpeg')
    expect(sniffMemoryType(bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A))).toBe('image/png')
    expect(sniffMemoryType(new Uint8Array([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')]))).toBe('image/webp')
    expect(sniffMemoryType(bytes(0x1A, 0x45, 0xDF, 0xA3, 0x01))).toBe('video/webm')
    expect(sniffMemoryType(new Uint8Array(box('ftyp', ascii('isom'))))).toBe('video/mp4')
    expect(sniffMemoryType(new Uint8Array(box('ftyp', ascii('qt  '))))).toBe('video/quicktime')
    expect(sniffMemoryType(new Uint8Array(box('moov', [])))).toBe('video/quicktime')
  })
  it('refuses anything else, a text file renamed .jpg included', () => {
    expect(sniffMemoryType(new TextEncoder().encode('hello, this is not a photo'))).toBeNull()
    expect(sniffMemoryType(new TextEncoder().encode('%PDF-1.7'))).toBeNull()
    expect(sniffMemoryType(bytes())).toBeNull()
    expect(MEMORY_WORDS.type).toBe('Only photos (JPEG, PNG, WebP) and clips (MP4, WebM, MOV)')
  })
  it('photo or clip', () => {
    expect(kindOf('image/png')).toBe('photo')
    expect(kindOf('video/quicktime')).toBe('clip')
  })
})

describe('a clip\'s length from its own header', () => {
  it('reads mvhd inside moov, at the start or after the media', () => {
    const start = new Uint8Array([...box('ftyp', ascii('isom')), ...box('moov', mvhd0(600, 9000)), ...box('mdat', [1, 2, 3])])
    expect(isoMediaSeconds(start)).toBe(15)
    const end = new Uint8Array([...box('ftyp', ascii('qt  ')), ...box('mdat', Array(50).fill(7)), ...box('moov', mvhd0(1000, 31_500))])
    expect(isoMediaSeconds(end)).toBe(31.5)
  })
  it('reads version 1 (64-bit times)', () => {
    const v1 = box('mvhd', [1, 0, 0, 0, ...Array(16).fill(0), ...u32(90_000), 0, 0, 0, 0, ...u32(90_000 * 12), ...Array(80).fill(0)])
    expect(isoMediaSeconds(new Uint8Array([...box('ftyp', ascii('isom')), ...box('moov', v1)]))).toBe(12)
  })
  it('null when there is no header to read, or the boxes are broken', () => {
    expect(isoMediaSeconds(new Uint8Array(box('ftyp', ascii('isom'))))).toBeNull()
    expect(isoMediaSeconds(new Uint8Array([0, 0, 0, 200, ...ascii('moov'), 1, 2]))).toBeNull()
    expect(isoMediaSeconds(bytes(0x1A, 0x45, 0xDF, 0xA3))).toBeNull()
  })
})

describe('when an album is open (D210, D240)', () => {
  it('opens on the first day, ends after 13 months past the last', () => {
    expect(albumState('2027-03-13', '2027-03-13', '2027-03-12', 13)).toEqual({ state: 'before', keptUntil: '2028-04-13' })
    expect(albumState('2027-03-13', '2027-03-13', '2027-03-13', 13).state).toBe('open')
    expect(albumState('2027-03-13', '2027-03-13', '2028-04-13', 13).state).toBe('open')
    expect(albumState('2027-03-13', '2027-03-13', '2028-04-14', 13).state).toBe('ended')
    // A month's end: 31 Jan 2027 is kept until 29 Feb 2028
    expect(albumState('2027-01-30', '2027-01-31', '2027-02-01', 13).keptUntil).toBe('2028-02-29')
  })
})

describe('the stop a photo was taken at', () => {
  const stops = [
    { product: 'cruise', date: '2027-03-13', time: '10:00' },
    { product: 'lunch', date: '2027-03-13', time: '13:30' },
    { product: 'gorge', date: '2027-03-14', time: '09:00' }
  ]
  it('is the last stop that had started by then, that day', () => {
    expect(stopAt(stops, '2027-03-13T14:32:00Z')).toBe('lunch')
    expect(stopAt(stops, '2027-03-13T10:00:00Z')).toBe('cruise')
    expect(stopAt(stops, '2027-03-14T18:00:00.000Z')).toBe('gorge')
  })
  it('none before the day\'s first stop, on another day, or with no time', () => {
    expect(stopAt(stops, '2027-03-13T08:59:00Z')).toBeNull()
    expect(stopAt(stops, '2027-03-15T12:00:00Z')).toBeNull()
    expect(stopAt(stops, null)).toBeNull()
    expect(stopAt(stops, 'yesterday')).toBeNull()
  })
})

describe('when an item counts as taken', () => {
  const now = new Date('2027-03-14T12:00:00Z')
  it('the phone\'s time, from the day before the trip to now', () => {
    expect(takenTime('2027-03-13T14:32:00Z', '2027-03-13', now).toISOString()).toBe('2027-03-13T14:32:00.000Z')
    expect(takenTime('2027-03-12T09:00:00Z', '2027-03-13', now).toISOString()).toBe('2027-03-12T09:00:00.000Z')
  })
  it('when added, for an old photo, a future clock or nonsense', () => {
    expect(takenTime('2019-01-01T00:00:00Z', '2027-03-13', now)).toBe(now)
    expect(takenTime('2027-04-01T00:00:00Z', '2027-03-13', now)).toBe(now)
    expect(takenTime('soon', '2027-03-13', now)).toBe(now)
    expect(takenTime(null, '2027-03-13', now)).toBe(now)
  })
})

describe('credits (D210)', () => {
  it('the first name while the group keeps it, then "a friend"', () => {
    expect(creditName('Ama')).toBe('Ama')
    expect(creditName('Guest')).toBe('a friend')
    expect(creditName(null)).toBe('a friend')
  })
  it('a clip\'s length as the wall shows it', () => {
    expect(clipLength(24)).toBe('0:24')
    expect(clipLength(29.6)).toBe('0:30')
    expect(clipLength(null)).toBe('')
  })
})

describe('the wall, concept B (D240)', () => {
  const it_ = (id: string, by: string, takenAt: string, hearts = 0, kind: 'photo' | 'clip' = 'photo'): WallItem => ({ id, by, kind, takenAt, hearts, hearted: false })
  const items = [
    it_('a', 'ama', '2027-03-13T10:00:00Z', 2),
    it_('b', 'kojo', '2027-03-13T11:00:00Z', 0, 'clip'),
    it_('c', 'ama', '2027-03-13T12:00:00Z', 4),
    it_('d', 'esi', '2027-03-13T09:00:00Z', 1),
    it_('e', 'esi', '2027-03-13T13:00:00Z', 1)
  ]
  it('everything newest first, and the chips\' counts', () => {
    const w = wall(items, 'everyone', 'ama')
    expect(w.shown.map(i => i.id)).toEqual(['e', 'c', 'b', 'a', 'd'])
    expect(w.counts).toEqual({ everyone: 5, mine: 2, clips: 1, loved: 4 })
  })
  it('best of the day: the three most loved, the newest first on a tie; none until something has a heart', () => {
    expect(wall(items, 'everyone', null).best.map(i => i.id)).toEqual(['c', 'a', 'e'])
    expect(wall(items.map(i => ({ ...i, hearts: 0 })), 'everyone', null).best).toEqual([])
    // Only on Everyone
    expect(wall(items, 'mine', 'ama').best).toEqual([])
  })
  it('mine, clips, loved and one person\'s face', () => {
    expect(wall(items, 'mine', 'ama').shown.map(i => i.id)).toEqual(['c', 'a'])
    expect(wall(items, 'mine', null).shown).toEqual([])
    expect(wall(items, 'clips', null).shown.map(i => i.id)).toEqual(['b'])
    expect(wall(items, 'loved', null).shown.map(i => i.id)).toEqual(['e', 'c', 'a', 'd'])
    expect(wall(items, 'face:esi', null).shown.map(i => i.id)).toEqual(['e', 'd'])
  })
})

describe('Save everything: the zip (D210)', () => {
  it('crc32 matches the standard value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xCBF43926)
  })
  it('parts of at most the limit, in order, never an empty part', () => {
    const items = [{ size: 5 }, { size: 4 }, { size: 3 }, { size: 9 }]
    expect(memoryParts(items, 10).map(p => p.map(i => i.size))).toEqual([[5, 4], [3], [9]])
    expect(memoryParts([], 10)).toEqual([])
    expect(memoryParts([{ size: 20 }], 10)).toEqual([[{ size: 20 }]])
  })
  it('writes a zip that unzip reads back byte for byte, leaving out a missing item', async () => {
    const a = new TextEncoder().encode('first photo bytes')
    const b = new Uint8Array(70_000).map((_, i) => i % 251)
    const chunks: Uint8Array[] = []
    for await (const c of zipStream([
      { name: '001-a.jpg', at: new Date('2027-03-13T10:00:00Z'), read: async () => a },
      { name: '002-gone.jpg', at: new Date(), read: async () => null },
      { name: '003-b.mp4', at: new Date('2027-03-13T11:00:00Z'), read: async () => b }
    ])) chunks.push(c)
    const dir = mkdtempSync(join(tmpdir(), 'zip-'))
    writeFileSync(join(dir, 'x.zip'), Buffer.concat(chunks))
    const list = execFileSync('unzip', ['-Z1', join(dir, 'x.zip')]).toString().trim().split('\n')
    expect(list).toEqual(['001-a.jpg', '003-b.mp4'])
    expect(execFileSync('unzip', ['-p', join(dir, 'x.zip'), '001-a.jpg']).toString()).toBe('first photo bytes')
    expect(Buffer.compare(execFileSync('unzip', ['-p', join(dir, 'x.zip'), '003-b.mp4']), Buffer.from(b))).toBe(0)
    execFileSync('unzip', ['-tq', join(dir, 'x.zip')])
  })
})

describe('the anniversary note (D211, D242)', () => {
  it('is due a year after the last day; 29 Feb falls on 28 Feb', () => {
        expect(anniversaryOf('2027-03-13')).toBe('2028-03-13')
    expect(anniversaryOf('2028-02-29')).toBe('2029-02-28')
    const m = anniversaryText('Kojo\'s 30th', 93, '/g/abcdefghjkmn/memories')
    expect(m.title).toBe('One year ago today')
    expect(m.body).toBe('Kojo\'s 30th: 93 memories are waiting in your album.')
    expect(anniversaryText('Trip', 1, '/x').body).toBe('Trip: 1 memory is waiting in your album.')
  })
  it('goes outside live mode only to a phone whose number was allowlisted when it asked', () => {
    const env = { NUXT_MESSAGES_ALLOWLIST: '+233240000099' }
    expect(pushAllowed({ email: null, phone: null }, env)).toBe(false)
    expect(pushAllowed({ email: null, phone: null, allowlisted: false }, env)).toBe(false)
    expect(pushAllowed({ email: null, phone: null, allowlisted: true }, env)).toBe(true)
    expect(pushAllowed({ email: null, phone: null }, { NUXT_MESSAGES_LIVE: 'true' })).toBe(true)
  })
})

describe('who may remove (D210)', () => {
  it('the adder or an organiser, a sys-admin or the job; never anyone else, and never the photographer\'s set by the group', () => {
        const item = { memberId: 'ama', shelf: 'group' }
    expect(mayDestroy(item, { member: 'ama', role: 'member' })).toBe(true)
    expect(mayDestroy(item, { member: 'kojo', role: 'member' })).toBe(false)
    expect(mayDestroy(item, { member: 'kojo', role: 'organiser' })).toBe(true)
    expect(mayDestroy(item, { sysAdmin: 'u1' })).toBe(true)
    expect(mayDestroy(item, { job: 'retention' })).toBe(true)
    expect(mayDestroy({ memberId: 'p', shelf: 'partner' }, { member: 'kojo', role: 'organiser' })).toBe(false)
  })
})

describe('hidden details out on the server (D243)', () => {
  const has = (b: Uint8Array, s: string) => Buffer.from(b).includes(Buffer.from(s))
  it('a JPEG loses Exif, XMP, IPTC and comments, and keeps JFIF, its tables and the image', () => {
    const seg = (m: number, body: string) => [0xFF, m, 0, body.length + 2, ...ascii(body)]
    const image = [0xFF, 0xDA, 0, 4, 1, 2, 9, 9, 9, 0xFF, 0xD9]
    const jpg = new Uint8Array([0xFF, 0xD8, ...seg(0xE0, 'JFIF\0'), ...seg(0xE1, 'Exif\0\0GPS 5.6N'), ...seg(0xE1, 'http://ns.adobe.com/xap/'), ...seg(0xED, 'Photoshop 3.0'), ...seg(0xFE, 'made at the lake'), ...seg(0xDB, 'tables'), ...image])
    const out = scrubMemory('image/jpeg', jpg)
    expect(has(out, 'Exif') || has(out, 'GPS') || has(out, 'adobe') || has(out, 'Photoshop') || has(out, 'lake')).toBe(false)
    expect(has(out, 'JFIF') && has(out, 'tables')).toBe(true)
    expect([...out.slice(-image.length)]).toEqual(image)
    expect(sniffMemoryType(out)).toBe('image/jpeg')
  })
  it('a PNG loses its text, time and Exif chunks', () => {
    const chunk = (t: string, body: string) => [...u32(body.length), ...ascii(t), ...ascii(body), 0, 0, 0, 0]
    const png = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...chunk('IHDR', 'abcdefghijklm'), ...chunk('tEXt', 'Location 5.6N'), ...chunk('eXIf', 'MM'), ...chunk('IDAT', 'pixels'), ...chunk('IEND', '')])
    const out = scrubMemory('image/png', png)
    expect(has(out, 'Location') || has(out, 'eXIf')).toBe(false)
    expect(has(out, 'IHDR') && has(out, 'pixels') && has(out, 'IEND')).toBe(true)
  })
  it('a WebP loses its EXIF and XMP chunks, their flags and the RIFF size follows', () => {
    const le = (n: number) => [n & 255, n >> 8 & 255, n >> 16 & 255, n >> 24 & 255]
    const chunk = (t: string, body: number[]) => [...ascii(t), ...le(body.length), ...body, ...(body.length % 2 ? [0] : [])]
    const body = [...ascii('WEBP'), ...chunk('VP8X', [0x0C, 0, 0, 0, 1, 0, 0, 1, 0, 0]), ...chunk('VP8 ', [1, 2, 3, 4]), ...chunk('EXIF', ascii('GPS 5.6N')), ...chunk('XMP ', ascii('<x/>'))]
    const webp = new Uint8Array([...ascii('RIFF'), ...le(body.length), ...body])
    const out = scrubMemory('image/webp', webp)
    expect(has(out, 'GPS') || has(out, 'XMP ')).toBe(false)
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8)
    expect(out[20]! & 0x0C).toBe(0)
    expect(sniffMemoryType(out)).toBe('image/webp')
  })
  it('an MP4 or MOV: user data and metadata become free space of the same size; the length still reads', () => {
    const where = box('udta', box('\xA9xyz', ascii('+05.6-000.2/')))
    const meta = box('meta', ascii('com.apple.quicktime.location.ISO6709'))
    const mov = new Uint8Array([...box('ftyp', ascii('qt  ')), ...box('moov', [...mvhd0(600, 9000), ...meta, ...box('trak', where), ...where]), ...box('mdat', [1, 2, 3])])
    const out = scrubMemory('video/quicktime', mov)
    expect(out.length).toBe(mov.length)
    expect(has(out, 'udta') || has(out, 'meta') || has(out, '+05.6') || has(out, 'location')).toBe(false)
    expect(isoMediaSeconds(out)).toBe(15)
    expect([...out.slice(-11)]).toEqual([...mov.slice(-11)])
  })
})

describe('the guest of honour\'s invite (#588, D258)', () => {
  it('works for 7 days, never past the album\'s last day', () => {
    const now = new Date('2026-12-19T10:00:00Z')
    expect(inviteExpiry(now, '2028-01-31').toISOString()).toBe('2026-12-26T10:00:00.000Z')
    expect(inviteExpiry(now, '2026-12-21').toISOString()).toBe('2026-12-21T23:59:59.000Z')
  })

  it('the guest of honour removes only their own, never the photographer\'s set', () => {
    const honour = { member: 'h', role: 'member' as const }
    expect(mayDestroy({ memberId: 'h', shelf: 'group' }, honour)).toBe(true)
    expect(mayDestroy({ memberId: 'a', shelf: 'group' }, honour)).toBe(false)
    expect(mayDestroy({ memberId: 'h', shelf: 'partner' }, honour)).toBe(false)
  })
})

describe('forgetting a guest destroys what they added (#589, D259)', () => {
  it('a sys-admin forgetting a guest may destroy any of their items', () => {
    expect(mayDestroy({ memberId: 'x', shelf: 'group' }, { forgotten: 'admin-1' })).toBe(true)
  })
})

describe('the photographer\'s set (#587, D208)', () => {
  it('only the photographer takes back its own; nobody in the group removes it', () => {
    const theirs = { memberId: 'p', shelf: 'partner', supplierOrganizationId: 'org-a' }
    expect(mayDestroy(theirs, { partner: 'org-a', user: 'u' })).toBe(true)
    expect(mayDestroy(theirs, { partner: 'org-b', user: 'u' })).toBe(false)
    expect(mayDestroy({ memberId: 'm', shelf: 'group', supplierOrganizationId: null }, { partner: 'org-a', user: 'u' })).toBe(false)
    expect(mayDestroy(theirs, { member: 'm', role: 'organiser' })).toBe(false)
    expect(mayDestroy(theirs, { job: 'retention' })).toBe(true)
  })
})

describe('an album\'s limits (#662, D276)', () => {
  it('says each limit with the album\'s own numbers, and the defaults as built', () => {
    const d = limitWords(albumLimitsOf(MEMORY_DEFAULTS))
    expect(d.photoSize).toBe('That photo is over 10 MB')
    expect(d.clipSize).toBe('That clip is over 40 MB')
    expect(d.clipLong).toBe('That clip is over 30 seconds')
    expect(d.member).toBe('You\'ve added 60, the most one person can add to an album. Remove one to add another.')
    expect(d.group).toBe('The album has 300, the most it can hold. Someone could remove one to make room.')
    expect(d.partner).toBe('Your set has 200, the most a photographer\'s set can hold. Take one back to add another.')
    expect(limitWords(albumLimitsOf({ ...MEMORY_DEFAULTS, memberMaxItems: 20, clipMaxSeconds: 60 })).member).toMatch(/^You've added 20,/)
  })
  it('an invite lasts the album\'s days, never past its last day', () => {
    const now = new Date('2026-12-19T10:00:00Z')
    expect(inviteExpiry(now, '2028-01-31', 2).toISOString()).toBe('2026-12-21T10:00:00.000Z')
    expect(inviteExpiry(now, '2026-12-20', 30).toISOString()).toBe('2026-12-20T23:59:59.000Z')
  })
})
