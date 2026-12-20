/**
 * Getting an item ready on the phone (#133, D209), before anything is sent.
 * A photo is redrawn at 2048 px on its long edge as JPEG, with a 320 px copy
 * for the wall: redrawing keeps only the pixels, so the hidden details go,
 * where it was taken included. Only the time it was taken is read first, to
 * place it on the trip. A clip is sent as taken (no re-encoding in Phase 1);
 * the phone reads its length and, where it can, draws its first frame as the
 * small copy. Loaded only when the guest adds something.
 */
import { MEMORY_WORDS, PHOTO_LONG_EDGE, SMALL_EDGE } from '../../shared/utils/memories'
import { MB, limitWords, type AlbumLimits } from '../../shared/utils/memoryLimits'

export interface Ready { file: Blob, small: Blob | null, takenAt: string | null, seconds: number | null, width: number | null, height: number | null }
export class NotReady extends Error {}

const toBlob = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((resolve, reject) => c.toBlob(b => b ? resolve(b) : reject(new NotReady('This photo couldn\'t be read')), 'image/jpeg', q))

function draw(src: CanvasImageSource, w: number, h: number, edge: number) {
  const scale = Math.min(1, edge / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * scale))
  c.height = Math.max(1, Math.round(h * scale))
  const ctx = c.getContext('2d')
  if (!ctx) throw new NotReady('This phone can\'t prepare photos')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, c.width, c.height)
  return c
}

/**
 * When a JPEG says it was taken (Exif DateTimeOriginal, else DateTime), as
 * the phone's local time read as Ghana time (UTC). Only this is read from
 * the photo's details; nothing else leaves the phone.
 */
export async function exifTaken(file: Blob): Promise<string | null> {
  try {
    const b = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer())
    if (b[0] !== 0xFF || b[1] !== 0xD8) return null
    const v = new DataView(b.buffer)
    let i = 2
    while (i + 4 < b.length && b[i] === 0xFF) {
      const marker = b[i + 1]!
      const len = v.getUint16(i + 2)
      if (marker === 0xE1 && String.fromCharCode(...b.slice(i + 4, i + 8)) === 'Exif') {
        const t = i + 10
        const le = b[t] === 0x49
        const u16 = (o: number) => v.getUint16(t + o, le)
        const u32 = (o: number) => v.getUint32(t + o, le)
        const read = (ifd: number, tag: number): number | null => {
          if (t + ifd + 2 > b.length) return null
          const n = u16(ifd)
          for (let k = 0; k < n; k++) {
            const e = ifd + 2 + k * 12
            if (t + e + 12 > b.length) return null
            if (u16(e) === tag) return u32(e + 8)
          }
          return null
        }
        const text = (off: number | null) => off == null || t + off + 19 > b.length ? null : String.fromCharCode(...b.slice(t + off, t + off + 19))
        const ifd0 = u32(4)
        const exif = read(ifd0, 0x8769)
        const s = text(exif != null ? read(exif, 0x9003) : null) ?? text(read(ifd0, 0x0132))
        const m = s && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(s)
        return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : null
      }
      if (marker === 0xDA) break
      i += 2 + len
    }
  }
  catch { /* no date: it counts as added now */ }
  return null
}

export async function readyPhoto(file: File): Promise<Ready> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions)
  }
  catch {
    throw new NotReady(MEMORY_WORDS.type)
  }
  try {
    const full = draw(bmp, bmp.width, bmp.height, PHOTO_LONG_EDGE)
    const small = draw(full, full.width, full.height, SMALL_EDGE)
    return {
      file: await toBlob(full, 0.86),
      small: await toBlob(small, 0.78),
      takenAt: (await exifTaken(file)) ?? (file.lastModified ? new Date(file.lastModified).toISOString() : null),
      seconds: null,
      width: full.width,
      height: full.height
    }
  }
  finally {
    bmp.close()
  }
}

/** A clip as taken, within the album's size and length (#662; the server checks again) */
export async function readyClip(file: File, l: AlbumLimits): Promise<Ready> {
  if (file.size > l.clipMb * MB) throw new NotReady(limitWords(l).clipSize)
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new NotReady('I couldn\'t read how long that clip is. Try another.')), 8000)
      video.onloadedmetadata = () => {
        clearTimeout(t)
        resolve()
      }
      video.onerror = () => {
        clearTimeout(t)
        reject(new NotReady(MEMORY_WORDS.type))
      }
      video.src = url
    })
    const seconds = video.duration
    if (!Number.isFinite(seconds)) throw new NotReady('I couldn\'t read how long that clip is. Try another.')
    if (seconds > l.clipSeconds + 0.5) throw new NotReady(limitWords(l).clipLong)
    // The first frame as the small copy, where the phone can draw it; a clip still goes without one
    let small: Blob | null = null
    try {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('no frame')), 4000)
        video.onseeked = () => {
          clearTimeout(t)
          resolve()
        }
        video.currentTime = Math.min(0.1, seconds / 2)
      })
      if (video.videoWidth) small = await toBlob(draw(video, video.videoWidth, video.videoHeight, SMALL_EDGE), 0.78)
    }
    catch { /* no small copy */ }
    return { file, small, takenAt: file.lastModified ? new Date(file.lastModified).toISOString() : null, seconds: Math.round(seconds * 10) / 10, width: video.videoWidth || null, height: video.videoHeight || null }
  }
  finally {
    URL.revokeObjectURL(url)
  }
}

/** Photo or clip by what the phone says it is; the server checks the bytes again */
export const readyItem = (file: File, l: AlbumLimits) => file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name) ? readyClip(file, l) : readyPhoto(file)
