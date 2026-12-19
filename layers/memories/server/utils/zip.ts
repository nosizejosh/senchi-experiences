/**
 * A plain zip writer for Save everything (#133, D210): stored, not
 * compressed (photos and clips are compressed already), written one file at
 * a time so the server holds one item in memory, never the album. Offsets
 * are 32-bit, so a part stays under ZIP_PART_BYTES and a bigger album saves
 * in parts (memoryParts()).
 */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(bytes: Uint8Array): number {
  let c = 0xFFFFFFFF
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xFF]! ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}

/** Under 4 GiB with room for headers: 2 GiB of items a part */
export const ZIP_PART_BYTES = 2 * 1024 ** 3

/** Items split into parts of at most ZIP_PART_BYTES, in order */
export function memoryParts<T extends { size: number }>(items: T[], max = ZIP_PART_BYTES): T[][] {
  const parts: T[][] = []
  let cur: T[] = []
  let total = 0
  for (const i of items) {
    if (cur.length && total + i.size > max) {
      parts.push(cur)
      cur = []
      total = 0
    }
    cur.push(i)
    total += i.size
  }
  if (cur.length) parts.push(cur)
  return parts
}

function dosTime(d: Date): { time: number, date: number } {
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((Math.max(1980, d.getUTCFullYear()) - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate()
  }
}

/**
 * Yields a zip of the entries, reading each one's bytes only when it is
 * written. An entry whose bytes are missing is left out.
 */
export async function * zipStream(entries: { name: string, at: Date, read: () => Promise<Uint8Array | null> }[]): AsyncGenerator<Uint8Array> {
  const central: Uint8Array[] = []
  let offset = 0
  let count = 0
  const enc = new TextEncoder()
  for (const e of entries) {
    const data = await e.read()
    if (!data) continue
    const name = enc.encode(e.name)
    const crc = crc32(data)
    const { time, date } = dosTime(e.at)
    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034B50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true) // names in UTF-8
    lv.setUint16(8, 0, true) // stored
    lv.setUint16(10, time, true)
    lv.setUint16(12, date, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, data.length, true)
    lv.setUint16(26, name.length, true)
    lv.setUint16(28, 0, true)
    local.set(name, 30)
    const cd = new Uint8Array(46 + name.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, 0x02014B50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, time, true)
    cv.setUint16(14, date, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, data.length, true)
    cv.setUint16(28, name.length, true)
    cv.setUint32(42, offset, true)
    cd.set(name, 46)
    central.push(cd)
    yield local
    yield data
    offset += local.length + data.length
    count++
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0)
  for (const c of central) yield c
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054B50, true)
  ev.setUint16(8, count, true)
  ev.setUint16(10, count, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  yield end
}
