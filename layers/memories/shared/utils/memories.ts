/**
 * Memories (#133, D208 to D211, D240 to D243): the rules the album's page
 * and server share. Pure, so both sides and the unit tests use the same
 * numbers and words (tests/unit/memories/memories.test.ts).
 */
import { memoryKeptUntil } from '../../../booking/shared/utils/retention'

/** The album key travels in this header on every change (D241); reads may use the album's cookie instead */
export const MEMORY_KEY_HEADER = 'x-memory-key'
/** The album key as an HttpOnly cookie, one per album by its path (D241): the page's server render, photos, clips and Save everything */
export const ALBUM_COOKIE = 'senchi_album'
/** Where the album's cookie is sent: its page and its routes, nowhere else on the site */
export const albumCookiePaths = (code: string) => [`/g/${code}/memories`, `/api/memories/${code}`]
/** The album key on the phone: 32 random bytes, base64url */
export const ALBUM_KEY = /^[\w-]{40,60}$/
/** The phone's own id for an item, so a retry never adds it twice */
export const CLIENT_ID = /^[\w-]{8,64}$/

/** D209: a photo is redrawn to this on its long edge, with a small copy for the wall */
export const PHOTO_LONG_EDGE = 2048
export const SMALL_EDGE = 320
/** D209 (D164's cap): a photo as sent, after the phone made it smaller */
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024
/** D209, a first guess to test with real phone clips; Supabase's free plan takes 50 MB an upload */
export const CLIP_MAX_BYTES = 40 * 1024 * 1024
export const CLIP_MAX_SECONDS = 30
/** A small copy is a 320 px JPEG or WebP: far under this */
export const SMALL_MAX_BYTES = 400 * 1024
/** D209: items a member may add, and a group */
export const MEMBER_MAX_ITEMS = 60
export const GROUP_MAX_ITEMS = 300
/** The photographer's set, on its own shelf (#587): not counted in the group's 300 */
export const PARTNER_MAX_ITEMS = 200
/** D209: what the phone keeps while there's no signal, then drops */
export const QUEUE_MAX_DAYS = 3
/** Open pages look for changes this often while on screen (as the group page) */
export const MEMORY_POLL_MS = 15_000

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const CLIP_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'] as const
export type MemoryType = typeof PHOTO_TYPES[number] | typeof CLIP_TYPES[number]
export const MEMORY_EXT: Record<MemoryType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }
export const kindOf = (t: MemoryType): 'photo' | 'clip' => (PHOTO_TYPES as readonly string[]).includes(t) ? 'photo' : 'clip'

/** The words a refused item shows (the test plan quotes them) */
export const MEMORY_WORDS = {
  type: 'Only photos (JPEG, PNG, WebP) and clips (MP4, WebM, MOV)',
  photoSize: 'That photo is over 10 MB',
  clipSize: 'That clip is over 40 MB',
  clipLong: `That clip is over ${CLIP_MAX_SECONDS} seconds`,
  member: `You've added ${MEMBER_MAX_ITEMS}, the most one person can add to an album. Remove one to add another.`,
  group: `The album has ${GROUP_MAX_ITEMS}, the most it can hold. Someone could remove one to make room.`,
  partner: `Your set has ${PARTNER_MAX_ITEMS}, the most a photographer's set can hold. Take one back to add another.`,
  notYours: 'Only the person who added it, or an organiser, can remove it. You can choose Not in our story instead.',
  notYourMark: 'Only the person who marked it, or an organiser, can put it back in the story.',
  ended: 'This album has ended',
  forTrip: 'This album is for the people on the trip. Open it from the group\'s page.'
} as const

/**
 * What the bytes really are (never the name or the browser's type): JPEG,
 * PNG and WebP photos; MP4 and MOV clips (ISO media: `ftyp` at 4, or an old
 * QuickTime file starting with one of its own boxes) and WebM (EBML).
 */
export function sniffMemoryType(bytes: Uint8Array): MemoryType | null {
  const at = (i: number, ...want: number[]) => bytes.length >= i + want.length && want.every((b, k) => bytes[i + k] === b)
  const ascii = (i: number, s: string) => at(i, ...[...s].map(c => c.charCodeAt(0)))
  if (at(0, 0xFF, 0xD8, 0xFF)) return 'image/jpeg'
  if (at(0, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) return 'image/png'
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
  if (at(0, 0x1A, 0x45, 0xDF, 0xA3)) return 'video/webm'
  if (ascii(4, 'ftyp')) return ascii(8, 'qt  ') ? 'video/quicktime' : 'video/mp4'
  if (['moov', 'mdat', 'wide', 'free'].some(b => ascii(4, b))) return 'video/quicktime'
  return null
}

/**
 * A clip's length from its own header (MP4 and MOV: the movie header, `mvhd`,
 * inside `moov`, which a phone may write at the start or the end). Null when
 * it can't be read (WebM, or a damaged file): then the phone's own reading is
 * used, still capped (D209).
 */
export function isoMediaSeconds(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const name = (i: number) => String.fromCharCode(bytes[i]!, bytes[i + 1]!, bytes[i + 2]!, bytes[i + 3]!)
  /** The boxes between start and end: [type, start of its content, end] */
  function * boxes(start: number, end: number): Generator<[string, number, number]> {
    let i = start
    while (i + 8 <= end) {
      let size = view.getUint32(i)
      let head = 8
      if (size === 1) {
        if (i + 16 > end) return
        const big = view.getBigUint64(i + 8)
        if (big > BigInt(end - i)) return
        size = Number(big)
        head = 16
      }
      else if (size === 0) size = end - i
      if (size < head || i + size > end) return
      yield [name(i + 4), i + head, i + size]
      i += size
    }
  }
  for (const [type, s, e] of boxes(0, bytes.length)) {
    if (type !== 'moov') continue
    for (const [inner, cs, ce] of boxes(s, e)) {
      if (inner !== 'mvhd' || cs + 4 > ce) continue
      const version = bytes[cs]
      // version 0: 4-byte times; version 1: 8-byte times
      const scaleAt = cs + (version === 1 ? 20 : 12)
      if (scaleAt + (version === 1 ? 12 : 8) > ce) return null
      const scale = view.getUint32(scaleAt)
      const duration = version === 1 ? Number(view.getBigUint64(scaleAt + 4)) : view.getUint32(scaleAt + 4)
      return scale ? duration / scale : null
    }
  }
  return null
}

/** Where an album is: not open until the trip's first day; open until 13 months after its last (D210), then ended */
export function albumState(onDate: string, endsOn: string, today: string): { state: 'before' | 'open' | 'ended', keptUntil: string } {
  const keptUntil = memoryKeptUntil(endsOn)
  return { state: today < onDate ? 'before' : today > keptUntil ? 'ended' : 'open', keptUntil }
}

/**
 * The stop a photo was taken at: the last stop that had started by then on
 * its day (Ghana time is UTC). Null before the first stop of a day, on a day
 * with no stops, or with no time at all.
 */
export function stopAt(stops: { product: string, date: string, time: string }[], takenAt: string | null): string | null {
  if (!takenAt || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(takenAt)) return null
  const day = takenAt.slice(0, 10)
  const clock = takenAt.slice(11, 16)
  const started = stops.filter(s => s.date === day && /^\d\d:\d\d$/.test(s.time) && s.time <= clock)
  return started.sort((a, b) => a.time.localeCompare(b.time)).at(-1)?.product ?? null
}

/**
 * When an item counts as taken: the phone's time if it falls between the
 * day before the trip and now; otherwise when it was added. A phone's clock
 * or a photo's own date can be anything (an old photo from the library).
 */
export function takenTime(claimed: unknown, onDate: string, now: Date): Date {
  const t = typeof claimed === 'string' || typeof claimed === 'number' ? new Date(claimed) : null
  const from = Date.parse(`${onDate}T00:00:00Z`) - 86_400_000
  return t && !Number.isNaN(t.getTime()) && t.getTime() >= from && t.getTime() <= now.getTime() + 5 * 60_000 ? t : now
}

/** A credit's name: the first name while the group keeps it (D160), then "a friend" */
export const creditName = (firstName: string | null | undefined) => !firstName || firstName === 'Guest' ? 'a friend' : firstName

/** One item on the wall, as the album's view gives it */
export interface WallItem {
  id: string
  kind: 'photo' | 'clip'
  by: string | null
  takenAt: string
  hearts: number
  hearted: boolean
}
export type WallFilter = 'everyone' | 'mine' | 'clips' | 'loved' | `face:${string}`

/**
 * Concept B, the wall (D240): the chips' counts, "Best of the day" (the most
 * loved, up to three, only once something has a heart) and everything newest
 * first, narrowed by the chip or the face tapped.
 */
export function wall<T extends WallItem>(items: T[], filter: WallFilter, me: string | null) {
  const newest = [...items].sort((a, b) => b.takenAt.localeCompare(a.takenAt) || b.id.localeCompare(a.id))
  const counts = {
    everyone: items.length,
    mine: me ? items.filter(i => i.by === me).length : 0,
    clips: items.filter(i => i.kind === 'clip').length,
    loved: items.filter(i => i.hearts > 0).length
  }
  const pick = (i: T) => filter === 'everyone'
    ? true
    : filter === 'mine'
      ? !!me && i.by === me
      : filter === 'clips'
        ? i.kind === 'clip'
        : filter === 'loved'
          ? i.hearts > 0
          : i.by === filter.slice(5)
  const shown = newest.filter(pick)
  const best = filter === 'everyone' ? [...items].filter(i => i.hearts > 0).sort((a, b) => b.hearts - a.hearts || b.takenAt.localeCompare(a.takenAt)).slice(0, 3) : []
  return { counts, best, shown }
}

/** A clip's length as the wall shows it: 0:24 */
export const clipLength = (s: number | null | undefined) => s == null ? '' : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`

/** How long the guest of honour's invite works (D258): 7 days, never past the last day the album is kept */
export const INVITE_DAYS = 7
export const inviteExpiry = (now: Date, keptUntil: string) => new Date(Math.min(now.getTime() + INVITE_DAYS * 86_400_000, Date.parse(`${keptUntil}T23:59:59Z`)))

/**
 * Who removes an item (D210): its adder, an organiser, a sys-admin for abuse
 * (D208), the 13-month job, or a sys-admin forgetting the guest who added it
 * (System → Guests and data, D259; `forgotten` is that sys-admin's id)
 */
export type DestroyBy =
  | { member: string, role: 'organiser' | 'member' }
  | { sysAdmin: string }
  | { forgotten: string }
  | { partner: string, user: string }
  | { job: 'retention' }

export function mayDestroy(item: { memberId: string, shelf: string, supplierOrganizationId?: string | null }, by: DestroyBy): boolean {
  if ('job' in by || 'sysAdmin' in by || 'forgotten' in by) return true
  // The photographer's set is the photographer's to take back (D208), never the group's; and only their own
  if ('partner' in by) return item.shelf === 'partner' && item.supplierOrganizationId === by.partner
  if (item.shelf !== 'group') return false
  return by.role === 'organiser' || item.memberId === by.member
}

/** The first anniversary of a trip's last day (29 Feb → 28 Feb), when the one note goes (D211) */
export function anniversaryOf(lastDay: string): string {
  const [y, m, d] = lastDay.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate()
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** The words of the one note (D211): no name, no number; the trip's name and how many are waiting */
export function anniversaryText(title: string, waiting: number, url: string) {
  return {
    title: 'One year ago today',
    body: `${title}: ${waiting === 1 ? '1 memory is' : `${waiting} memories are`} waiting in your album.`,
    url,
    tag: 'memories-anniversary'
  }
}

/**
 * Hidden details out, on the server too (D243), whatever the phone did: a
 * photo's Exif, XMP, IPTC and comments (where it was taken, the camera, the
 * time), and a clip's user data and metadata boxes (an iPhone's or Android's
 * location among them). Pixels and sound are untouched. JPEG and PNG lose
 * those segments and chunks; WebP its EXIF and XMP chunks (and their flags);
 * an MP4 or MOV has its `udta` and `meta` boxes turned into empty `free`
 * boxes of the same size (zeroed), so no offset in the file moves. A WebM is kept as it is (a
 * browser's recorder writes no location). Returns a new array.
 */
export function scrubMemory(type: MemoryType, input: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(input)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const name = (i: number) => String.fromCharCode(bytes[i]!, bytes[i + 1]!, bytes[i + 2]!, bytes[i + 3]!)
  if (type === 'image/jpeg') {
    const keep: Uint8Array[] = [bytes.subarray(0, 2)]
    let i = 2
    while (i + 4 <= bytes.length && bytes[i] === 0xFF) {
      const marker = bytes[i + 1]!
      if (marker === 0xDA) break // the image itself starts: copy the rest as it is
      if (marker === 0xD8 || (marker >= 0xD0 && marker <= 0xD7) || marker === 0x01 || marker === 0xFF) {
        keep.push(bytes.subarray(i, i + 2))
        i += 2
        continue
      }
      const len = view.getUint16(i + 2)
      const end = Math.min(bytes.length, i + 2 + len)
      // APP1 (Exif, XMP), APP13 (IPTC), COM: dropped; the rest (JFIF, the colour profile, the tables) kept
      if (marker !== 0xE1 && marker !== 0xED && marker !== 0xFE) keep.push(bytes.subarray(i, end))
      i = end
    }
    keep.push(bytes.subarray(i))
    const out = new Uint8Array(keep.reduce((n, k) => n + k.length, 0))
    let o = 0
    for (const k of keep) {
      out.set(k, o)
      o += k.length
    }
    return out
  }
  if (type === 'image/png') {
    const keep: Uint8Array[] = [bytes.subarray(0, 8)]
    let i = 8
    while (i + 12 <= bytes.length) {
      const len = view.getUint32(i)
      const end = Math.min(bytes.length, i + 12 + len)
      if (!['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'].includes(name(i + 4))) keep.push(bytes.subarray(i, end))
      i = end
    }
    const out = new Uint8Array(keep.reduce((n, k) => n + k.length, 0))
    let o = 0
    for (const k of keep) {
      out.set(k, o)
      o += k.length
    }
    return out
  }
  if (type === 'image/webp') {
    const keep: Uint8Array[] = []
    let i = 12
    while (i + 8 <= bytes.length) {
      const len = view.getUint32(i + 4, true)
      const end = Math.min(bytes.length, i + 8 + len + (len % 2))
      const id = name(i)
      if (id !== 'EXIF' && id !== 'XMP ') {
        const chunk = new Uint8Array(bytes.subarray(i, end))
        if (id === 'VP8X' && chunk.length > 8) chunk[8] = chunk[8]! & ~0x0C // the EXIF and XMP flags
        keep.push(chunk)
      }
      i = end
    }
    const body = keep.reduce((n, k) => n + k.length, 0)
    const out = new Uint8Array(12 + body)
    out.set(bytes.subarray(0, 12))
    new DataView(out.buffer).setUint32(4, 4 + body, true)
    let o = 12
    for (const k of keep) {
      out.set(k, o)
      o += k.length
    }
    return out
  }
  if (type === 'video/mp4' || type === 'video/quicktime') {
    const walk = (start: number, end: number, depth: number) => {
      let i = start
      while (i + 8 <= end) {
        let size = view.getUint32(i)
        let head = 8
        if (size === 1) {
          if (i + 16 > end) return
          size = Number(view.getBigUint64(i + 8))
          head = 16
        }
        else if (size === 0) size = end - i
        if (size < head || i + size > end) return
        const t = name(i + 4)
        if (t === 'udta' || t === 'meta') {
          bytes.set([0x66, 0x72, 0x65, 0x65], i + 4) // 'free'
          bytes.fill(0, i + head, i + size) // and nothing left in it to read
        }
        else if (depth < 3 && (t === 'moov' || t === 'trak' || t === 'mdia' || t === 'minf')) walk(i + head, i + size, depth + 1)
        i += size
      }
    }
    walk(0, bytes.length, 0)
  }
  return bytes
}
